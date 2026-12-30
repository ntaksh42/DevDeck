use super::search_fts::LocalSearchFilters;
use super::{AppDatabase, CachedPr, CachedWorkItem};
use crate::db::OrganizationDraft;

fn setup() -> (tempfile::NamedTempFile, AppDatabase) {
    let file = tempfile::NamedTempFile::new().unwrap();
    let db = AppDatabase::new(file.path().into());
    db.initialize().unwrap();
    db.upsert_organization(OrganizationDraft {
        id: "contoso".into(),
        name: "contoso".into(),
        display_name: None,
        base_url: "https://dev.azure.com/contoso".into(),
        auth_provider: "pat".into(),
        credential_key: "test-placeholder".into(),
        authenticated_user_id: None,
        authenticated_user_display_name: None,
        authenticated_user_unique_name: None,
        provider_kind: "azdo".into(),
    })
    .unwrap();
    (file, db)
}

#[test]
fn trigram_fts_finds_japanese_substrings_and_short_queries() {
    let (_file, db) = setup();
    db.replace_pull_requests_for_projects(
        "contoso",
        &["p1"],
        &[CachedPr {
            org_id: "contoso".into(),
            project_id: "p1".into(),
            project_name: "Platform".into(),
            repository_id: "r1".into(),
            repository_name: "api".into(),
            pull_request_id: 101,
            title: "ログイン認証のタイムアウトを修正".into(),
            status: "active".into(),
            created_by: Some("Alice".into()),
            created_by_id: None,
            creation_date: "2026-05-01T00:00:00Z".into(),
            source_ref_name: "fix/auth".into(),
            target_ref_name: "main".into(),
            web_url: None,
            is_draft: false,
            source_commit_id: None,
        }],
    )
    .unwrap();
    db.upsert_work_items(&[CachedWorkItem {
        org_id: "contoso".into(),
        project_id: "p1".into(),
        project_name: "Platform".into(),
        id: 502,
        title: "認証エラーの調査".into(),
        work_item_type: Some("Bug".into()),
        state: Some("Active".into()),
        assigned_to: Some("Bob".into()),
        assigned_to_unique_name: None,
        changed_date: Some("2026-05-02T00:00:00Z".into()),
        web_url: None,
        tags: Some("auth; 緊急".into()),
    }])
    .unwrap();

    let (prs, wis) = db
        .search_local_index("contoso", "タイムア", &LocalSearchFilters::default(), 20)
        .unwrap();
    assert_eq!(prs.len(), 1);
    assert_eq!(prs[0].pull_request_id, 101);
    assert!(wis.is_empty());

    let (prs_short, wis_short) = db
        .search_local_index("contoso", "認証", &LocalSearchFilters::default(), 20)
        .unwrap();
    assert_eq!(prs_short.len(), 1);
    assert_eq!(wis_short.len(), 1);

    let (prs_id, _) = db
        .search_local_index("contoso", "101", &LocalSearchFilters::default(), 20)
        .unwrap();
    assert_eq!(prs_id.len(), 1);

    let (_, wis_quote) = db
        .search_local_index(
            "contoso",
            "認証\"エラー",
            &LocalSearchFilters::default(),
            20,
        )
        .unwrap();
    assert!(wis_quote.is_empty());

    // Re-running initialize stays idempotent.
    db.initialize().unwrap();
}

#[test]
fn every_word_must_match_in_any_column() {
    let (_file, db) = setup();
    let item = |id: i64, title: &str, assignee: &str| CachedWorkItem {
        org_id: "contoso".into(),
        project_id: "p1".into(),
        project_name: "Platform".into(),
        id,
        title: title.into(),
        work_item_type: None,
        state: None,
        assigned_to: Some(assignee.into()),
        assigned_to_unique_name: None,
        changed_date: None,
        web_url: None,
        tags: None,
    };
    db.upsert_work_items(&[
        item(1, "決済の再試行を直す", "佐藤 Hanako"),
        item(2, "決済の再試行を直す", "鈴木 Taro"),
        item(3, "ログインの修正", "佐藤 Hanako"),
    ])
    .unwrap();
    let find = |query: &str| {
        let (_, items) = db
            .search_local_index("contoso", query, &LocalSearchFilters::default(), 10)
            .unwrap();
        items.into_iter().map(|item| item.id).collect::<Vec<_>>()
    };
    // Two short words, a long with a short one, and two long ones.
    assert_eq!(find("決済 佐藤"), vec![1]);
    assert_eq!(find("再試行 佐藤"), vec![1]);
    assert_eq!(find("Hanako 再試行"), vec![1]);
    assert_eq!(find("再試行"), vec![2, 1]);
    assert!(find("再試行 該当なし").is_empty());
}
