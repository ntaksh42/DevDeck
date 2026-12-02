use rusqlite::params;
use tempfile::NamedTempFile;

use super::pr_comment_seen::{get_pr_comment_seen, set_pr_comment_seen};
use super::snooze::{list_snoozed_items, upsert_snoozed_item};
use super::test_support::make_org_draft;
use super::*;

#[test]
fn failed_settings_save_rolls_back_earlier_changes() {
    let conn = Connection::open_in_memory().unwrap();
    migrate(&conn).unwrap();
    let original = update_app_settings(
        &conn,
        AppSettings {
            review_result_folder_path: Some("C:/original-reviews".into()),
            ..AppSettings::default()
        },
    )
    .unwrap();
    conn.execute_batch(
        "CREATE TRIGGER reject_last_setting BEFORE INSERT ON app_settings
         WHEN NEW.key = 'experimental_auto_update_check'
         BEGIN SELECT RAISE(ABORT, 'simulated settings write failure'); END;",
    )
    .unwrap();

    let changed = AppSettings {
        review_result_folder_path: Some("C:/new-reviews".into()),
        read_only_validation_mode_enabled: true,
        ..original.clone()
    };
    assert!(update_app_settings(&conn, changed).is_err());
    assert_eq!(get_app_settings(&conn).unwrap(), original);
}

#[test]
fn open_applies_connection_pragmas() {
    let db_file = tempfile::NamedTempFile::new().unwrap();
    let db = AppDatabase::new(db_file.path().to_path_buf());
    db.initialize().unwrap();

    let conn = db.open().unwrap();
    let synchronous: i64 = conn
        .query_row("PRAGMA synchronous", [], |row| row.get(0))
        .unwrap();
    assert_eq!(synchronous, 1, "synchronous should be NORMAL");
    let busy_timeout: i64 = conn
        .query_row("PRAGMA busy_timeout", [], |row| row.get(0))
        .unwrap();
    assert_eq!(busy_timeout, 3000);
    let journal_mode: String = conn
        .query_row("PRAGMA journal_mode", [], |row| row.get(0))
        .unwrap();
    assert_eq!(journal_mode, "wal");
}

#[test]
fn open_upgrades_existing_non_wal_db_to_wal() {
    let db_file = tempfile::NamedTempFile::new().unwrap();
    let path = db_file.path().to_path_buf();

    // Simulate a pre-existing DB that is on a rollback journal rather than
    // WAL (e.g. created before WAL was applied, or downgraded externally).
    {
        let conn = Connection::open(&path).unwrap();
        conn.pragma_update_and_check(None, "journal_mode", "DELETE", |_| Ok(()))
            .unwrap();
        let mode: String = conn
            .query_row("PRAGMA journal_mode", [], |row| row.get(0))
            .unwrap();
        assert_eq!(mode, "delete", "DB should start in a non-WAL mode");
    }

    let db = AppDatabase::new(path);
    let conn = db.open().unwrap();
    let journal_mode: String = conn
        .query_row("PRAGMA journal_mode", [], |row| row.get(0))
        .unwrap();
    assert_eq!(journal_mode, "wal", "open() should re-apply WAL");
}

#[test]
fn pr_comment_seen_roundtrips() {
    let conn = Connection::open_in_memory().unwrap();
    migrate(&conn).unwrap();
    upsert_organization(&conn, make_org_draft("org")).unwrap();
    assert_eq!(
        get_pr_comment_seen(&conn, "org", "repo", 42).unwrap(),
        PrCommentCursor::Unseen
    );
    let first = [(1, 100)].into();
    set_pr_comment_seen(&conn, "org", "repo", 42, &first).unwrap();
    assert_eq!(
        get_pr_comment_seen(&conn, "org", "repo", 42).unwrap(),
        PrCommentCursor::Threads(first)
    );
    let next = [(1, 150), (2, 1)].into();
    set_pr_comment_seen(&conn, "org", "repo", 42, &next).unwrap();
    assert_eq!(
        get_pr_comment_seen(&conn, "org", "repo", 42).unwrap(),
        PrCommentCursor::Threads(next)
    );
}

#[test]
fn snoozed_items_roundtrip() {
    let conn = Connection::open_in_memory().unwrap();
    migrate(&conn).unwrap();
    upsert_organization(&conn, make_org_draft("org")).unwrap();

    assert!(list_snoozed_items(&conn, "org", "pull_request")
        .unwrap()
        .is_empty());

    upsert_snoozed_item(
        &conn,
        "org",
        "pull_request",
        "repo:42",
        "2026-06-20T09:00:00Z",
        Some("100"),
    )
    .unwrap();
    upsert_snoozed_item(&conn, "org", "work_item", "7", "2026-06-18T09:00:00Z", None).unwrap();

    let prs = list_snoozed_items(&conn, "org", "pull_request").unwrap();
    assert_eq!(prs.len(), 1);
    assert_eq!(prs[0].item_key, "repo:42");
    assert_eq!(prs[0].baseline_activity.as_deref(), Some("100"));

    // Re-snoozing the same key updates the deadline and baseline in place.
    upsert_snoozed_item(
        &conn,
        "org",
        "pull_request",
        "repo:42",
        "2026-06-25T09:00:00Z",
        Some("150"),
    )
    .unwrap();
    let prs = list_snoozed_items(&conn, "org", "pull_request").unwrap();
    assert_eq!(prs.len(), 1);
    assert_eq!(prs[0].snooze_until, "2026-06-25T09:00:00Z");
    assert_eq!(prs[0].baseline_activity.as_deref(), Some("150"));

    let work_items = list_snoozed_items(&conn, "org", "work_item").unwrap();
    assert_eq!(work_items.len(), 1);
    assert_eq!(work_items[0].baseline_activity, None);
}

#[test]
fn upsert_preserves_created_at_and_updates_user() {
    let conn = Connection::open_in_memory().unwrap();
    migrate(&conn).unwrap();

    let first = upsert_organization(
        &conn,
        OrganizationDraft {
            authenticated_user_id: Some("user-1".to_string()),
            authenticated_user_display_name: Some("First User".to_string()),
            ..make_org_draft("contoso")
        },
    )
    .unwrap();

    let second = upsert_organization(
        &conn,
        OrganizationDraft {
            authenticated_user_id: Some("user-2".to_string()),
            authenticated_user_display_name: Some("Second User".to_string()),
            ..make_org_draft("contoso")
        },
    )
    .unwrap();

    assert_eq!(first.created_at, second.created_at);
    assert_eq!(
        second.authenticated_user_display_name.as_deref(),
        Some("Second User")
    );
    assert_eq!(list_organizations(&conn).unwrap().len(), 1);
}

#[test]
fn app_settings_can_be_saved_and_cleared() {
    let conn = Connection::open_in_memory().unwrap();
    migrate(&conn).unwrap();

    assert_eq!(get_app_settings(&conn).unwrap(), AppSettings::default());

    let saved = update_app_settings(
        &conn,
        AppSettings {
            review_result_folder_path: Some("C:/reports".to_string()),
            work_item_result_folder_path: Some("C:/reports/work-items".to_string()),
            show_window_hotkey: Some("Ctrl+Alt+D".to_string()),
            agent_command: None,
            codex_command: Some("codex exec {notes}".to_string()),
            default_agent: Some("codex".to_string()),
            agent_auto_post_enabled: true,
            claude_model: Some("opus".to_string()),
            codex_model: None,
            claude_model_choices: None,
            codex_model_choices: Some("gpt-5.1, gpt-5.1-mini".to_string()),
            agent_workspace_path: Some("C:/src/workspace".to_string()),
            inbox_insight_enabled: true,
            inbox_insight_model: Some("sonnet".to_string()),
            inbox_insight_max_per_sync: 99,
            auto_agent_enabled: true,
            auto_agent_max_per_sync: 99,
            auto_agent_interval_minutes: 99999,
            auto_agent_pipelines_enabled: true,
            read_only_validation_mode_enabled: true,
            desktop_notifications_enabled: true,
            notification_content_preview_enabled: false,
            notify_work_item_assignments: true,
            notify_work_item_state_changes: false,
            notify_pr_review_requests: false,
            notify_pr_vote_resets: true,
            notify_pr_comment_replies: false,
            quiet_hours_enabled: true,
            quiet_hours_start: "23:30".to_string(),
            quiet_hours_end: "06:15".to_string(),
            review_stale_threshold_days: 7,
            work_item_stale_threshold_days: 14,
            notification_rules: vec![NotificationRule {
                types: vec!["reviewRequested".to_string()],
                projects: vec!["Platform".to_string()],
                repositories: Vec::new(),
                mute: false,
            }],
            experimental_features_enabled: true,
            experimental_usage_stats: true,
            experimental_retry_toasts: false,
            experimental_diagnostics_export: true,
            experimental_cross_org_summary: true,
            experimental_auto_update_check: true,
        },
    )
    .unwrap();
    assert_eq!(
        saved.review_result_folder_path.as_deref(),
        Some("C:/reports")
    );
    assert_eq!(saved.review_stale_threshold_days, 7);
    assert_eq!(saved.work_item_stale_threshold_days, 14);
    assert_eq!(saved.notification_rules.len(), 1);
    assert_eq!(saved.notification_rules[0].types, vec!["reviewRequested"]);
    assert!(saved.experimental_features_enabled);
    assert!(saved.experimental_usage_stats);
    assert!(!saved.experimental_retry_toasts);
    assert!(saved.experimental_diagnostics_export);
    assert!(saved.experimental_cross_org_summary);
    assert!(saved.experimental_auto_update_check);
    assert_eq!(saved.notification_rules[0].projects, vec!["Platform"]);
    assert_eq!(saved.show_window_hotkey.as_deref(), Some("Ctrl+Alt+D"));
    assert!(saved.read_only_validation_mode_enabled);
    assert!(saved.inbox_insight_enabled);
    assert_eq!(saved.inbox_insight_model.as_deref(), Some("sonnet"));
    assert_eq!(saved.inbox_insight_max_per_sync, 10);
    assert!(saved.auto_agent_enabled);
    assert_eq!(saved.auto_agent_max_per_sync, 10);
    assert_eq!(saved.auto_agent_interval_minutes, 1440);
    assert!(saved.auto_agent_pipelines_enabled);
    assert!(saved.desktop_notifications_enabled);
    assert!(!saved.notification_content_preview_enabled);
    assert!(saved.notify_work_item_assignments);
    assert!(!saved.notify_work_item_state_changes);
    assert!(!saved.notify_pr_review_requests);
    assert!(saved.notify_pr_vote_resets);
    assert!(!saved.notify_pr_comment_replies);
    assert!(saved.quiet_hours_enabled);
    assert_eq!(saved.quiet_hours_start, "23:30");
    assert_eq!(saved.quiet_hours_end, "06:15");

    let cleared = update_app_settings(
        &conn,
        AppSettings {
            review_result_folder_path: Some("   ".to_string()),
            show_window_hotkey: Some("   ".to_string()),
            ..AppSettings::default()
        },
    )
    .unwrap();
    assert_eq!(cleared, AppSettings::default());
}

#[test]
fn legacy_approval_setting_does_not_disable_automation_and_is_removed_on_save() {
    let conn = Connection::open_in_memory().unwrap();
    migrate(&conn).unwrap();
    for (key, value) in [
        ("auto_agent_enabled", "true"),
        ("auto_agent_approval_enabled", "true"),
        ("auto_agent_max_per_sync", "4"),
        ("auto_agent_interval_minutes", "30"),
    ] {
        conn.execute(
            "INSERT INTO app_settings(key, value, updated_at) VALUES (?1, ?2, '')",
            params![key, value],
        )
        .unwrap();
    }

    let settings = get_app_settings(&conn).unwrap();
    assert!(settings.auto_agent_enabled);
    assert_eq!(settings.auto_agent_max_per_sync, 4);
    assert_eq!(settings.auto_agent_interval_minutes, 30);
    assert!(serde_json::to_value(&settings)
        .unwrap()
        .get("autoAgentApprovalEnabled")
        .is_none());

    let saved = update_app_settings(&conn, settings.clone()).unwrap();
    assert_eq!(saved, settings);
    let legacy_rows: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM app_settings WHERE key = 'auto_agent_approval_enabled'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(legacy_rows, 0);
}

#[test]
fn cascade_delete_clears_cache() {
    let conn = Connection::open_in_memory().unwrap();
    migrate(&conn).unwrap();
    upsert_organization(&conn, make_org_draft("org1")).unwrap();

    conn.execute(
        "INSERT OR REPLACE INTO work_items(org_id, project_id, project_name, id, title) VALUES (?1, ?2, ?3, ?4, ?5)",
        params!["org1", "p1", "P1", 1_i64, "Test task"],
    )
    .unwrap();

    let wi_count: i64 = conn
        .query_row("SELECT count(*) FROM work_items", [], |r| r.get(0))
        .unwrap();
    let fts_wi: i64 = conn
        .query_row("SELECT count(*) FROM work_items_fts", [], |r| r.get(0))
        .unwrap();
    assert_eq!((wi_count, fts_wi), (1, 1));

    conn.execute("DELETE FROM organizations WHERE id = 'org1'", [])
        .unwrap();

    let wi_count: i64 = conn
        .query_row("SELECT count(*) FROM work_items", [], |r| r.get(0))
        .unwrap();
    let fts_wi: i64 = conn
        .query_row("SELECT count(*) FROM work_items_fts", [], |r| r.get(0))
        .unwrap();
    assert_eq!((wi_count, fts_wi), (0, 0));
}

#[test]
fn sync_state_upsert_and_read() {
    let tf = NamedTempFile::new().unwrap();
    let db = AppDatabase::new(tf.path().to_path_buf());
    db.initialize().unwrap();
    db.upsert_organization(make_org_draft("org1")).unwrap();

    db.update_sync_state(
        "prs:org1",
        "org1",
        Some("2024-01-01T00:00:00Z"),
        0,
        None,
        Some("warning"),
    )
    .unwrap();
    let state = db.get_sync_state("prs:org1").unwrap().unwrap();
    assert_eq!(state.error_count, 0);
    assert_eq!(
        state.last_synced_at.as_deref(),
        Some("2024-01-01T00:00:00Z")
    );
    assert_eq!(state.last_warning.as_deref(), Some("warning"));

    db.update_sync_state("prs:org1", "org1", None, 2, Some("timeout"), None)
        .unwrap();
    let state = db.get_sync_state("prs:org1").unwrap().unwrap();
    assert_eq!(state.error_count, 2);
    assert_eq!(state.last_error.as_deref(), Some("timeout"));
    assert_eq!(state.last_warning, None);
    // A failed sync must not erase the last successful sync timestamp.
    assert_eq!(
        state.last_synced_at.as_deref(),
        Some("2024-01-01T00:00:00Z")
    );
}

#[test]
fn list_mention_history_ranks_by_interaction_count() {
    let tf = NamedTempFile::new().unwrap();
    let db = AppDatabase::new(tf.path().to_path_buf());
    db.initialize().unwrap();
    db.upsert_organization(make_org_draft("org1")).unwrap();

    db.record_mention_interaction(
        "org1",
        "alice@corp.com",
        "Alice",
        None,
        "2026-06-01T00:00:00Z",
    )
    .unwrap();
    db.record_mention_interaction(
        "org1",
        "bob@corp.com",
        "Bob",
        Some("bob-id"),
        "2026-06-02T00:00:00Z",
    )
    .unwrap();
    db.record_mention_interaction("org1", "bob@corp.com", "Bob", None, "2026-06-03T00:00:00Z")
        .unwrap();

    let entries = db.list_mention_history("org1", 10).unwrap();
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[0].unique_name, "bob@corp.com");
    assert_eq!(entries[0].display_name, "Bob");
    assert_eq!(entries[0].user_id.as_deref(), Some("bob-id"));
    assert_eq!(entries[1].unique_name, "alice@corp.com");
}

#[test]
fn list_assignee_history_ranks_by_interaction_count() {
    let tf = NamedTempFile::new().unwrap();
    let db = AppDatabase::new(tf.path().to_path_buf());
    db.initialize().unwrap();
    db.upsert_organization(make_org_draft("org1")).unwrap();

    db.record_assignee_interaction(
        "org1",
        "alice@corp.com",
        "Alice",
        None,
        "2026-06-01T00:00:00Z",
    )
    .unwrap();
    db.record_assignee_interaction(
        "org1",
        "bob@corp.com",
        "Bob",
        Some("bob-id"),
        "2026-06-02T00:00:00Z",
    )
    .unwrap();
    db.record_assignee_interaction("org1", "bob@corp.com", "Bob", None, "2026-06-03T00:00:00Z")
        .unwrap();

    let entries = db.list_assignee_history("org1", 10).unwrap();
    assert_eq!(entries.len(), 2);
    assert_eq!(entries[0].unique_name, "bob@corp.com");
    assert_eq!(entries[0].display_name, "Bob");
    assert_eq!(entries[0].user_id.as_deref(), Some("bob-id"));
    assert_eq!(entries[1].unique_name, "alice@corp.com");

    // Assignee history must stay separate from mention history.
    assert!(db.list_mention_history("org1", 10).unwrap().is_empty());
}

#[test]
fn search_work_items_fts_falls_back_to_like_for_cjk_substrings() {
    let conn = Connection::open_in_memory().unwrap();
    migrate(&conn).unwrap();
    upsert_organization(&conn, make_org_draft("org1")).unwrap();

    conn.execute(
        "INSERT OR REPLACE INTO work_items(org_id, project_id, project_name, id, title) VALUES (?1, ?2, ?3, ?4, ?5)",
        params!["org1", "p1", "Project One", 7_i64, "ユーザーログイン機能を修正"],
    )
    .unwrap();

    // Mid-string CJK term: FTS prefix queries cannot match, LIKE fallback should.
    let results = search_work_items_fts(&conn, "org1", "修正").unwrap();
    assert_eq!(results.len(), 1);
    assert_eq!(results[0].id, 7);

    let results = search_work_items_fts(&conn, "org1", "存在しない語").unwrap();
    assert!(results.is_empty());
}
