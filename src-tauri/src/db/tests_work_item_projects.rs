use rusqlite::Connection;

use super::test_support::make_org_draft;
use super::{migrate, upsert_organization, upsert_work_items, CachedWorkItem};

#[test]
fn a_renamed_project_updates_items_that_did_not_change() {
    let conn = Connection::open_in_memory().unwrap();
    migrate(&conn).unwrap();
    upsert_organization(&conn, make_org_draft("org1")).unwrap();
    let item = |project: &str| CachedWorkItem {
        org_id: "org1".into(),
        project_id: "p1".into(),
        project_name: project.into(),
        id: 1,
        title: "Item".into(),
        work_item_type: None,
        state: None,
        assigned_to: None,
        assigned_to_unique_name: None,
        changed_date: Some("2026-01-01T00:00:00Z".into()),
        web_url: Some(format!(
            "https://dev.azure.com/org1/{project}/_workitems/edit/1"
        )),
        tags: None,
    };
    upsert_work_items(&conn, &[item("Old")]).unwrap();
    upsert_work_items(&conn, &[item("New")]).unwrap();
    let stored: (String, String) = conn
        .query_row("SELECT project_name, web_url FROM work_items", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .unwrap();
    assert_eq!(stored.0, "New");
    assert!(stored.1.contains("/New/"));
}
