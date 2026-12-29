use super::super::test_support::make_org_draft;
use super::super::CachedReviewPr;
use super::*;
use crate::pr_review::PrLocator;

fn db() -> (AppDatabase, Organization, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let db = AppDatabase::new(dir.path().join("test.sqlite3"));
    db.initialize().unwrap();
    let org = connect(&db, "me");
    (db, org, dir)
}

fn connect(db: &AppDatabase, user: &str) -> Organization {
    let mut draft = make_org_draft("contoso");
    draft.authenticated_user_id = Some(user.to_string());
    db.upsert_organization(draft).unwrap()
}

/// What a sync that found exactly these active review PRs does.
fn sync(db: &AppDatabase, ids: &[i64]) {
    let rows: Vec<_> = ids
        .iter()
        .map(|&id| CachedReviewPr {
            org_id: "contoso".into(),
            project_id: "project".into(),
            project_name: "Project".into(),
            repository_id: "repo".into(),
            repository_name: "Repo".into(),
            pull_request_id: id,
            title: "PR".into(),
            created_by: None,
            creation_date: "2026-12-01T00:00:00Z".into(),
            target_ref_name: "main".into(),
            web_url: None,
            my_vote: 0,
            my_vote_label: "none".into(),
            my_is_required: false,
            is_draft: false,
            merge_status: None,
            ci_status: None,
            ci_context: None,
            ci_check_count: 0,
            source_commit_id: None,
        })
        .collect();
    db.replace_review_pull_requests("contoso", &rows).unwrap();
}

fn input(pr: i64, path: &str) -> GetPullRequestFileDiffInput {
    GetPullRequestFileDiffInput {
        pr: PrLocator {
            organization_id: Some("contoso".into()),
            project_id: "project".into(),
            repository_id: "repo".into(),
            pull_request_id: pr,
        },
        file_path: path.into(),
        original_path: None,
        change_type: "edit".into(),
        base_commit_id: Some("a".repeat(40)),
        target_commit_id: Some("b".repeat(40)),
    }
}

fn file(text: &str) -> PrFileDiff {
    PrFileDiff {
        file_path: "/a.ts".into(),
        base_content: Some("old".into()),
        target_content: Some(text.into()),
        base_unavailable_reason: None,
        target_unavailable_reason: None,
    }
}

fn entry(org: &Organization, pr: i64, path: &str) -> Entry {
    Entry::new(org, &input(pr, path)).unwrap()
}

/// The running total and the real sum, which must agree after every change.
fn budget(db: &AppDatabase) -> (i64, i64) {
    db.open()
        .unwrap()
        .query_row(
            "SELECT total, (SELECT COALESCE(SUM(length(source)+COALESCE(length(plan),0)),0) FROM pr_diff_cache) FROM pr_diff_budget",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .unwrap()
}

#[test]
fn returns_the_file_and_its_plan_without_leaving_readable_text_on_disk() {
    let (db, org, dir) = db();
    sync(&db, &[1]);
    let entry = entry(&org, 1, "/a.ts");
    assert!(entry.read(&db).is_none());
    let id = entry.store(&db, &file("SECRET_SOURCE")).unwrap();
    save_plan(&db, &id, "SECRET_PLAN").unwrap();

    let hit = entry.read(&db).unwrap();
    assert_eq!(hit.file.target_content.as_deref(), Some("SECRET_SOURCE"));
    assert_eq!(hit.cached_plan.as_deref(), Some("SECRET_PLAN"));
    for found in std::fs::read_dir(dir.path()).unwrap() {
        let bytes = std::fs::read(found.unwrap().path()).unwrap();
        assert!(!bytes.windows(7).any(|part| part == b"SECRET_"));
    }
    let (total, sum) = budget(&db);
    assert!(total > 0 && total == sum);
}

#[test]
fn a_closed_pr_is_dropped_and_a_late_fetch_does_not_bring_it_back() {
    let (db, org, _dir) = db();
    sync(&db, &[1, 2, 3]);
    let entries = [1, 2, 3].map(|pr| entry(&org, pr, "/a.ts"));
    let ids = entries
        .each_ref()
        .map(|e| e.store(&db, &file("x")).unwrap());

    sync(&db, &[1, 2]); // 3 was completed or abandoned upstream.
    db.forget_closed_pull_request("contoso", "repo", 2).unwrap(); // Closed from the app.

    assert!(entries[0].read(&db).is_some());
    for closed in [1, 2] {
        assert!(entries[closed].read(&db).is_none());
        assert!(entries[closed].store(&db, &file("x")).is_none());
        assert!(save_plan(&db, &ids[closed], "plan").is_none());
        assert!(entries[closed].read(&db).is_none());
    }
    let (total, sum) = budget(&db);
    assert_eq!(total, sum);
}

#[test]
fn over_the_limit_the_files_read_longest_ago_go_first() {
    let (db, org, _dir) = db();
    sync(&db, &[1]);
    let entries: Vec<_> = (0..100)
        .map(|n| entry(&org, 1, &format!("/{n}.ts")))
        .collect();
    for entry in &entries {
        entry.store(&db, &file("x")).unwrap();
    }
    let conn = db.open().unwrap();
    // The first file is the oldest, but was opened again just now.
    conn.execute("UPDATE pr_diff_cache SET accessed = unixepoch() - 3600", [])
        .unwrap();
    entries[0].read(&db).unwrap();
    let limit = budget(&db).0 - 1;
    trim(&conn, limit).unwrap();

    assert!(entries[0].read(&db).is_some());
    assert!(entries[1].read(&db).is_none());
    assert!(entries[99].read(&db).is_some());
    let (total, sum) = budget(&db);
    assert!(total <= limit && total == sum);
}

#[test]
fn old_files_expire() {
    let (db, org, _dir) = db();
    sync(&db, &[1]);
    let entry = entry(&org, 1, "/a.ts");
    entry.store(&db, &file("x")).unwrap();
    let conn = db.open().unwrap();
    conn.execute("UPDATE pr_diff_cache SET created = created - ?1", [AGE])
        .unwrap();
    assert!(entry.read(&db).is_none());
    assert_eq!(expire(&conn).unwrap(), 1);
}

#[test]
fn another_connection_never_sees_or_receives_the_files() {
    let (db, org, _dir) = db();
    sync(&db, &[1]);
    let before = entry(&org, 1, "/a.ts");
    before.store(&db, &file("x")).unwrap();
    let other = connect(&db, "someone-else");
    assert!(before.read(&db).is_none());
    assert!(entry(&other, 1, "/a.ts").read(&db).is_none());
    // A fetch that started with the earlier sign-in finishes now.
    assert!(before.store(&db, &file("x")).is_none());
}

#[test]
fn reconnecting_the_same_account_clears_cached_rows() {
    let (db, org, _dir) = db();
    sync(&db, &[1]);
    let before = entry(&org, 1, "/a.ts");
    before.store(&db, &file("x")).unwrap();
    // Same account, URL, and provider: only updated_at changes on upsert.
    let mut refreshed = connect(&db, "me");
    while refreshed.updated_at == org.updated_at {
        std::thread::sleep(Duration::from_millis(2));
        refreshed = connect(&db, "me");
    }
    let rows: i64 = db
        .open()
        .unwrap()
        .query_row("SELECT count(*) FROM pr_diff_cache", [], |row| row.get(0))
        .unwrap();
    assert_eq!(rows, 0);
    assert_eq!(budget(&db), (0, 0));
}

#[test]
fn keeps_only_complete_files_of_fixed_commits() {
    let (db, org, _dir) = db();
    sync(&db, &[1]);
    let mut branch = input(1, "/a.ts");
    branch.target_commit_id = Some("main".into());
    assert!(Entry::new(&org, &branch).is_none());
    let mut partial = file("x");
    partial.base_unavailable_reason = Some("too large".into());
    assert!(entry(&org, 1, "/a.ts").store(&db, &partial).is_none());
    // The same file against another commit is another entry.
    entry(&org, 1, "/a.ts").store(&db, &file("x")).unwrap();
    let mut pushed = input(1, "/a.ts");
    pushed.target_commit_id = Some("c".repeat(40));
    assert!(Entry::new(&org, &pushed).unwrap().read(&db).is_none());
}

#[test]
fn a_sync_that_is_writing_does_not_delay_a_cached_file() {
    let (db, org, _dir) = db();
    sync(&db, &[1]);
    let entry = entry(&org, 1, "/a.ts");
    entry.store(&db, &file("x")).unwrap();
    let writer = db.open().unwrap();
    writer
        .execute_batch("UPDATE pr_diff_cache SET accessed = 0; BEGIN IMMEDIATE;")
        .unwrap();
    let started = std::time::Instant::now();
    assert!(entry.read(&db).is_some());
    assert!(started.elapsed() < Duration::from_secs(1));
}
