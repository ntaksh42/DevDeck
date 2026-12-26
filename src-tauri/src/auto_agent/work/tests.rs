use super::*;
use crate::auto_agent::state::{history_path, History};

fn database() -> (tempfile::TempDir, AppDatabase) {
    let dir = tempfile::tempdir().unwrap();
    let db = AppDatabase::new(dir.path().join("db.sqlite3"));
    db.initialize().unwrap();
    (dir, db)
}

#[test]
fn history_names_skip_labels_logs_and_temp_files() {
    assert_eq!(
        parse_history_name("pr-12.json"),
        Some((NoteTarget::PullRequest, 12))
    );
    assert_eq!(
        parse_history_name("wi-3.json"),
        Some((NoteTarget::WorkItem, 3))
    );
    assert_eq!(parse_history_name("pr-12.meta.json"), None);
    assert_eq!(parse_history_name("pr-12-1.log"), None);
    assert_eq!(parse_history_name("pr-12.tmp"), None);
}

#[test]
fn only_pipeline_histories_are_listed() {
    let (_dir, db) = database();
    let pipeline = history_path(&db, "org", "project", NoteTarget::Ask, 42);
    let pr = history_path(&db, "org", "repo", NoteTarget::PullRequest, 7);
    for path in [&pipeline, &pr] {
        History::default().save(path).unwrap();
    }
    fs::write(pipeline.with_extension("request.json"), "{}").unwrap();
    assert_eq!(pipeline_histories(&db), vec![pipeline]);
}

#[test]
fn exclusions_saved_by_older_versions_stay_in_force() {
    let (_dir, db) = database();
    assert!(excluded_keys(&db).is_empty());
    let folder = db.data_dir().join("auto-agent");
    fs::create_dir_all(&folder).unwrap();
    fs::write(
        folder.join("excluded.json"),
        r#"[{"organizationId":"org","target":"pull-request","id":4,"title":"WIP","scope":"search","scopeId":"r","excludedAt":null}]"#,
    )
    .unwrap();
    assert_eq!(
        excluded_keys(&db),
        [key("org", NoteTarget::PullRequest, 4)].into()
    );
}
