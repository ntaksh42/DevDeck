use tempfile::NamedTempFile;

use super::test_support::make_org_draft;
use super::*;

fn setup() -> (NamedTempFile, AppDatabase) {
    let tf = NamedTempFile::new().unwrap();
    let db = AppDatabase::new(tf.path().to_path_buf());
    db.initialize().unwrap();
    upsert_organization(&db.open().unwrap(), make_org_draft("org1")).unwrap();
    (tf, db)
}

fn pipeline(definition_id: i64, passed: bool, failed_build: Option<i64>) -> WatchedPipeline {
    WatchedPipeline {
        organization_id: "org1".into(),
        project_id: "proj".into(),
        project_name: "Project".into(),
        definition_id,
        definition_name: "CI".into(),
        branch: None,
        passed,
        failed_run: failed_build.map(|build_id| FailedPipelineRun {
            build_id,
            summary: format!("main · #{build_id}"),
            requested_for: Some("Avery Author".into()),
            web_url: Some(format!("https://example.test/{build_id}")),
        }),
    }
}

fn open(db: &AppDatabase) -> Vec<InboxItem> {
    db.list_inbox_items(None, InboxListState::Open, 50).unwrap()
}

#[test]
fn a_failed_run_waits_until_the_pipeline_passes() {
    let (_tf, db) = setup();
    let failed = [pipeline(1, false, Some(100)), pipeline(2, true, None)];
    assert_eq!(db.report_watched_pipelines(&failed).unwrap(), 1);
    let rows = open(&db);
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].kind, "pipeline_failed");
    assert_eq!((rows[0].subject_id, rows[0].comment_id), (1, 100));
    assert_eq!(rows[0].snippet.as_deref(), Some("main · #100"));

    // The same report again, and one from before the runs were loaded.
    assert_eq!(db.report_watched_pipelines(&failed).unwrap(), 0);
    let unknown = [pipeline(1, false, None)];
    assert_eq!(db.report_watched_pipelines(&unknown).unwrap(), 0);
    assert_eq!(open(&db).len(), 1);

    let passed = [pipeline(1, true, None)];
    assert_eq!(db.report_watched_pipelines(&passed).unwrap(), 1);
    assert!(open(&db).is_empty());
}

#[test]
fn a_newer_failure_updates_the_row_and_brings_a_done_one_back() {
    let (_tf, db) = setup();
    db.report_watched_pipelines(&[pipeline(1, false, Some(100))])
        .unwrap();
    db.report_watched_pipelines(&[pipeline(1, false, Some(101))])
        .unwrap();
    let rows = open(&db);
    assert_eq!(rows.len(), 1);
    assert_eq!((rows[0].comment_id, rows[0].hit_count), (101, 2));

    db.set_inbox_item_state(&[rows[0].id], "done", None)
        .unwrap();
    let same = [pipeline(1, false, Some(101))];
    assert_eq!(db.report_watched_pipelines(&same).unwrap(), 0);
    assert!(open(&db).is_empty());

    db.report_watched_pipelines(&[pipeline(1, false, Some(102))])
        .unwrap();
    let rows = open(&db);
    assert_eq!((rows[0].comment_id, rows[0].hit_count), (102, 1));
}

#[test]
fn a_pipeline_no_longer_watched_leaves_and_an_unknown_organization_is_skipped() {
    let (_tf, db) = setup();
    db.report_watched_pipelines(&[pipeline(1, false, Some(100))])
        .unwrap();
    assert_eq!(db.report_watched_pipelines(&[]).unwrap(), 1);
    assert!(open(&db).is_empty());

    let mut gone = pipeline(3, false, Some(300));
    gone.organization_id = "removed".into();
    assert_eq!(db.report_watched_pipelines(&[gone]).unwrap(), 0);
}

#[test]
fn the_same_run_comes_back_only_when_the_app_finished_the_row() {
    let (_tf, db) = setup();
    let failed = [pipeline(1, false, Some(100))];
    // A retried stage: the run before it counts while it runs, then it fails again.
    let retrying = [pipeline(1, true, None)];
    // No longer watched, then watched again.
    let unwatched: [WatchedPipeline; 0] = [];
    db.report_watched_pipelines(&failed).unwrap();
    for settled in [&retrying[..], &unwatched[..]] {
        assert_eq!(db.report_watched_pipelines(settled).unwrap(), 1);
        assert!(open(&db).is_empty());
        assert_eq!(db.report_watched_pipelines(&failed).unwrap(), 1);
        assert_eq!(open(&db)[0].hit_count, 1);
        assert_eq!(db.report_watched_pipelines(&failed).unwrap(), 0);
    }

    db.set_inbox_item_state(&[open(&db)[0].id], "done", None)
        .unwrap();
    db.report_watched_pipelines(&retrying).unwrap();
    assert_eq!(db.report_watched_pipelines(&failed).unwrap(), 0);
    assert!(open(&db).is_empty());
}

#[test]
fn watching_another_branch_replaces_the_row_even_with_an_older_run() {
    let (_tf, db) = setup();
    let every_branch = [pipeline(1, false, Some(1002))];
    db.report_watched_pipelines(&every_branch).unwrap();

    // The runs of the new branch have not loaded yet.
    let mut main = pipeline(1, false, None);
    main.branch = Some("main".into());
    db.report_watched_pipelines(&[main.clone()]).unwrap();
    assert!(open(&db).is_empty());

    main.failed_run = pipeline(1, false, Some(1000)).failed_run;
    db.report_watched_pipelines(&[main]).unwrap();
    let rows = open(&db);
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].comment_id, 1000);

    db.report_watched_pipelines(&every_branch).unwrap();
    let rows = open(&db);
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].comment_id, 1002);
}
