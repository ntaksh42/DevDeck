use super::*;

#[test]
fn activity_find_new_comments_with_thread_local_ids() {
    let (_tf, db, org) = setup();
    let original = thread(1, "active", vec![comment(12, "other", "older thread")]);
    let followed = thread(2, "active", vec![comment(1, ME, "request")]);
    let mut updated = scan(5, vec![original, followed]);
    update_comment_activity(&db, &org, &updated);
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

    assert_eq!(update_comment_activity(&db, &org, &updated), 1);
    update_comment_activity(&db, &org, &updated);
    assert_eq!(
        db.get_pr_comment_activity_revision("org1", "repo", 5)
            .unwrap(),
        Some(before + 1)
    );
}

#[test]
fn activity_upgrade_preserves_activity_newer_than_the_legacy_cursor() {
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

    assert_eq!(update_comment_activity(&db, &org, &snapshot), 1);
    assert_eq!(update_comment_activity(&db, &org, &snapshot), 0);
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
