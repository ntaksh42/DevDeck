use azdo_client::GitThread;

use super::helpers::{
    map_threads, root_comment_id, thread_resolved, validate_merge_strategy, validate_thread_status,
    validate_vote, ChangeFlags,
};

#[test]
fn map_threads_skips_deleted_and_flags_system_comments() {
    let threads: Vec<GitThread> = serde_json::from_value(serde_json::json!([
        { "id": 1, "isDeleted": true, "comments": [{ "id": 1, "content": "gone" }] },
        {
            "id": 2,
            "status": "active",
            "threadContext": {
                "filePath": "/src/app.ts",
                "rightFileStart": { "line": 12, "offset": 1 }
            },
            "comments": [
                { "id": 1, "content": "real", "commentType": "text", "author": { "id": "me-1" } },
                { "id": 2, "content": "voted", "commentType": "system" },
                { "id": 3, "content": "deleted", "commentType": "text", "isDeleted": true }
            ]
        }
    ]))
    .unwrap();

    let mapped = map_threads(threads, Some("me-1"));
    assert_eq!(mapped.len(), 1);
    assert_eq!(mapped[0].file_path.as_deref(), Some("/src/app.ts"));
    assert_eq!(mapped[0].right_line, Some(12));
    assert_eq!(mapped[0].left_line, None);
    assert_eq!(mapped[0].comments.len(), 2);
    assert!(!mapped[0].comments[0].is_system);
    assert!(mapped[0].comments[0].is_mine);
    assert!(mapped[0].comments[1].is_system);
}

#[test]
fn map_threads_reads_left_side_anchor() {
    let threads: Vec<GitThread> = serde_json::from_value(serde_json::json!([
        {
            "id": 3,
            "status": "active",
            "threadContext": {
                "filePath": "/src/app.ts",
                "leftFileStart": { "line": 8, "offset": 1 }
            },
            "comments": [{ "id": 1, "content": "on the old line" }]
        }
    ]))
    .unwrap();

    let mapped = map_threads(threads, None);
    assert_eq!(mapped.len(), 1);
    assert_eq!(mapped[0].left_line, Some(8));
    assert_eq!(mapped[0].right_line, None);
}

#[test]
fn validate_vote_accepts_only_known_values() {
    assert!(validate_vote(10).is_ok());
    assert!(validate_vote(5).is_ok());
    assert!(validate_vote(0).is_ok());
    assert!(validate_vote(-5).is_ok());
    assert!(validate_vote(-10).is_ok());
    assert!(validate_vote(3).is_err());
}

#[test]
fn validate_thread_status_accepts_known_statuses() {
    for status in [
        "active", "fixed", "wontFix", "closed", "byDesign", "pending",
    ] {
        assert!(
            validate_thread_status(status).is_ok(),
            "expected {status} ok"
        );
    }
    assert!(validate_thread_status("unknown").is_err());
    assert!(validate_thread_status("").is_err());
}

#[test]
fn validate_merge_strategy_accepts_known_strategies() {
    for strategy in ["noFastForward", "squash", "rebase", "rebaseMerge"] {
        assert!(validate_merge_strategy(strategy).is_ok());
    }
    assert!(validate_merge_strategy("ff").is_err());
    assert!(validate_merge_strategy("").is_err());
}

#[test]
fn change_flags_parse_handles_undelete_and_combined_tokens() {
    let undelete = ChangeFlags::parse("undelete");
    assert!(undelete.is_add);
    assert!(!undelete.is_delete);

    let edit_rename = ChangeFlags::parse("edit, rename");
    assert!(!edit_rename.is_add);
    assert!(!edit_rename.is_delete);

    let delete = ChangeFlags::parse("delete");
    assert!(delete.is_delete);
    assert!(!delete.is_add);
}

#[test]
fn thread_resolved_treats_unknown_as_open() {
    assert!(thread_resolved(Some("closed")));
    assert!(thread_resolved(Some("fixed")));
    assert!(!thread_resolved(Some("active")));
    assert!(!thread_resolved(Some("pending")));
    assert!(!thread_resolved(Some("unknown")));
    assert!(!thread_resolved(None));
}

#[test]
fn root_comment_id_picks_the_thread_root_not_first_visible() {
    let thread: GitThread = serde_json::from_value(serde_json::json!({
        "id": 5,
        "comments": [
            { "id": 10, "parentCommentId": 0, "content": "root" },
            { "id": 11, "parentCommentId": 10, "content": "reply" }
        ]
    }))
    .unwrap();
    assert_eq!(root_comment_id(&thread), 10);
}

#[test]
fn changed_file_reads_iteration_delete_and_rename_paths() {
    use super::helpers::changed_file;
    let entries: Vec<azdo_client::GitChangeEntry> = serde_json::from_value(serde_json::json!([
        { "changeType": "delete", "item": { "objectId": "a" }, "originalPath": "/web/span.html" },
        { "changeType": "rename", "item": { "path": "/docs/Git.md" }, "originalPath": "/GitCheatSheet.md" },
        { "changeType": "edit", "item": { "path": "/src/a.cs" }, "originalPath": "/src/a.cs" },
        { "changeType": "rename", "item": { "path": "/new.rs" }, "sourceServerItem": "/old.rs" },
        { "changeType": "add", "item": { "path": "/dir", "isFolder": true } }
    ]))
    .unwrap();
    let files: Vec<_> = entries.into_iter().filter_map(changed_file).collect();
    assert_eq!(files.len(), 4);
    assert_eq!(files[0].path, "/web/span.html");
    assert_eq!(files[0].original_path, None);
    assert_eq!(files[1].path, "/docs/Git.md");
    assert_eq!(files[1].original_path.as_deref(), Some("/GitCheatSheet.md"));
    assert_eq!(files[2].original_path, None);
    assert_eq!(files[3].original_path.as_deref(), Some("/old.rs"));
}

#[test]
fn map_threads_keeps_the_version_a_moved_thread_was_written_on() {
    let threads: Vec<GitThread> = serde_json::from_value(serde_json::json!([{
        "id": 4,
        "threadContext": { "filePath": "/a.ts", "rightFileStart": { "line": 20 } },
        "pullRequestThreadContext": {
            "iterationContext": { "firstComparingIteration": 1, "secondComparingIteration": 1 },
            "trackingCriteria": { "origRightFileStart": { "line": 9 } }
        },
        "comments": [{ "id": 1, "content": "x" }]
    }]))
    .unwrap();
    let mapped = map_threads(threads, None);
    assert_eq!(mapped[0].right_line, Some(20));
    let origin = mapped[0].origin.as_ref().unwrap();
    assert_eq!(origin.iteration_id, 1);
    assert_eq!(origin.right_line, Some(9));
    assert_eq!(origin.file_path.as_deref(), Some("/a.ts"));
}

#[test]
fn large_text_is_returned_intact_but_binary_is_not_displayed() {
    let text = "差分の末尾まで
"
    .repeat(70_000);
    let item = |binary| {
        serde_json::from_value(serde_json::json!({
            "content": text,
            "contentMetadata": { "isBinary": binary }
        }))
        .unwrap()
    };
    assert_eq!(
        super::helpers::text_side(item(false)),
        (Some(text.clone()), None)
    );
    assert_eq!(
        super::helpers::text_side(item(true)),
        (None, Some("binary".to_string()))
    );
}
