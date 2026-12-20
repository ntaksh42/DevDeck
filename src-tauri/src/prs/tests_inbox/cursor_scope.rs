use super::*;
use crate::prs::notifications::pr_comment_notification_items;

#[test]
fn notifications_find_new_comments_with_thread_local_ids() {
    let (_tf, db, org) = setup();
    let original = thread(1, "active", vec![comment(12, "other", "older thread")]);
    let followed = thread(2, "active", vec![comment(1, ME, "request")]);
    let mut updated = scan(5, vec![original, followed]);
    assert!(pr_comment_notifications_from(&db, &org, &updated).is_empty());
    let before = db
        .get_pr_comment_activity_revision("org1", "repo", 5)
        .unwrap()
        .unwrap();

    updated[0].threads[1]
        .comments
        .as_mut()
        .unwrap()
        .push(comment(2, "other", "new reply"));
    updated[0].threads.push(thread(
        3,
        "active",
        vec![comment(1, "other", &format!("@<{ME}> new mention"))],
    ));

    assert_eq!(pr_comment_notifications_from(&db, &org, &updated).len(), 2);
    assert!(pr_comment_notifications_from(&db, &org, &updated).is_empty());
    assert_eq!(
        db.get_pr_comment_activity_revision("org1", "repo", 5)
            .unwrap(),
        Some(before + 1)
    );
}

#[test]
fn notifications_upgrade_preserves_activity_newer_than_the_legacy_cursor() {
    let (file, db, org) = setup();
    let conn = rusqlite::Connection::open(file.path()).unwrap();
    conn.execute(
        "INSERT INTO pr_comment_seen(organization_id, repository_id, pull_request_id,
                                     activity_revision, updated_at)
         VALUES ('org1', 'repo', 5, 12, '2026-12-02T00:00:00Z')",
        [],
    )
    .unwrap();
    let snapshot = scan(
        5,
        vec![
            thread(
                1,
                "active",
                vec![
                    comment(11, ME, "request"),
                    comment(12, "other", "old reply"),
                    comment(13, "other", "new reply"),
                ],
            ),
            thread(
                2,
                "active",
                vec![comment(1, "other", &format!("@<{ME}> historical mention"))],
            ),
        ],
    );

    let hits = pr_comment_notifications_from(&db, &org, &snapshot);
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].snippet.as_deref(), Some("new reply"));
    assert!(pr_comment_notifications_from(&db, &org, &snapshot).is_empty());
    assert_eq!(
        db.get_pr_comment_activity_revision("org1", "repo", 5)
            .unwrap(),
        Some(13)
    );
}

#[test]
fn inbox_keeps_distinct_threads_with_the_same_new_comment_id() {
    let (_tf, db, org) = setup();
    let mut snapshot = scan(
        5,
        vec![thread(1, "active", vec![comment(12, "other", "old")])],
    );
    let groups = Default::default();
    assert_eq!(update_action_inbox(&db, &org, &snapshot, &groups).added, 0);

    snapshot[0].threads.extend([2, 3].map(|id| {
        thread(
            id,
            "active",
            vec![comment(1, "other", &format!("@<{ME}> question {id}"))],
        )
    }));
    assert_eq!(update_action_inbox(&db, &org, &snapshot, &groups).added, 2);
    assert_eq!(update_action_inbox(&db, &org, &snapshot, &groups).added, 0);

    let rows = db
        .list_inbox_items(Some("org1"), InboxListState::Open, 50)
        .unwrap();
    let mut thread_ids = rows.iter().map(|row| row.thread_id).collect::<Vec<_>>();
    thread_ids.sort_unstable();
    assert_eq!(thread_ids, [2, 3]);
}

#[test]
fn inbox_upgrade_keeps_comments_known_to_be_newer_than_the_legacy_cursor() {
    let (file, db, org) = setup();
    let conn = rusqlite::Connection::open(file.path()).unwrap();
    conn.execute(
        "INSERT INTO action_inbox_cursor(org_id, repository_id, subject_id, last_seen_comment_id)
         VALUES ('org1', 'repo', 5, 12)",
        [],
    )
    .unwrap();
    let mention = format!("@<{ME}> please review");
    let snapshot = scan(
        5,
        vec![
            thread(
                1,
                "active",
                vec![
                    comment(12, "other", &mention),
                    comment(13, "other", &mention),
                ],
            ),
            thread(2, "active", vec![comment(1, "other", &mention)]),
        ],
    );
    let groups = Default::default();
    assert_eq!(update_action_inbox(&db, &org, &snapshot, &groups).added, 1);
    assert_eq!(update_action_inbox(&db, &org, &snapshot, &groups).added, 0);

    let rows = db
        .list_inbox_items(Some("org1"), InboxListState::Open, 50)
        .unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!((rows[0].thread_id, rows[0].comment_id), (1, 13));
}

#[test]
fn comment_items_suppressed_on_first_observation() {
    let threads = vec![thread(
        1,
        "active",
        vec![comment(10, "me", "q"), comment(11, "other", "a")],
    )];
    let (hits, max) = pr_comment_notification_items(&threads, Some("me"), &PrCommentCursor::Unseen);
    assert!(hits.is_empty());
    assert_eq!(max, Some([(1, 11)].into()));
}

#[test]
fn comment_items_detects_reply_to_my_thread() {
    let threads = vec![thread(
        1,
        "active",
        vec![comment(10, "me", "q"), comment(12, "other", "a")],
    )];
    let cursor = PrCommentCursor::Threads([(1, 11)].into());
    let (hits, max) = pr_comment_notification_items(&threads, Some("me"), &cursor);
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].author.as_deref(), Some("other-name"));
    assert_eq!(max, Some([(1, 12)].into()));
}

#[test]
fn comment_items_detects_mention_without_my_thread() {
    let threads = vec![thread(
        1,
        "active",
        vec![comment(20, "other", "hello @<me-guid> please")],
    )];
    let cursor = PrCommentCursor::Threads(Default::default());
    let (hits, _max) = pr_comment_notification_items(&threads, Some("me-guid"), &cursor);
    assert_eq!(hits.len(), 1);
}

#[test]
fn comment_items_ignores_my_own_and_seen() {
    let threads = vec![thread(
        1,
        "active",
        vec![comment(30, "me", "note"), comment(31, "other", "unrelated")],
    )];
    let cursor = PrCommentCursor::Threads([(1, 31)].into());
    let (hits, _max) = pr_comment_notification_items(&threads, Some("me"), &cursor);
    assert!(hits.is_empty());
}

#[test]
fn comment_items_ignores_unrelated_thread() {
    let threads = vec![thread(
        1,
        "active",
        vec![comment(40, "alice", "hi"), comment(41, "bob", "yo")],
    )];
    let cursor = PrCommentCursor::Threads(Default::default());
    let (hits, max) = pr_comment_notification_items(&threads, Some("me"), &cursor);
    assert!(hits.is_empty());
    assert_eq!(max, Some([(1, 41)].into()));
}
