use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use crate::db::{AppDatabase, OrganizationDraft};
use crate::secrets::SecretStore;

use super::*;

pub(super) fn fixture() -> (
    tempfile::NamedTempFile,
    WorkItemService,
    Organization,
    TeamProject,
) {
    let file = tempfile::NamedTempFile::new().unwrap();
    let db = AppDatabase::new(file.path().to_path_buf());
    db.initialize().unwrap();
    let organization = db
        .upsert_organization(OrganizationDraft {
            id: "contoso".into(),
            name: "contoso".into(),
            display_name: None,
            base_url: "https://example.test/contoso".into(),
            auth_provider: "pat".into(),
            credential_key: "test:contoso".into(),
            authenticated_user_id: None,
            authenticated_user_display_name: None,
            authenticated_user_unique_name: None,
            provider_kind: "azdo".into(),
        })
        .unwrap();
    let service = WorkItemService::new(db, SecretStore);
    let project = TeamProject {
        id: "project".into(),
        name: "Project".into(),
    };
    (file, service, organization, project)
}

fn updated(id: i64) -> WorkItem {
    serde_json::from_value(serde_json::json!({ "id": id, "rev": 2, "fields": {} })).unwrap()
}

#[tokio::test]
async fn a_bulk_change_sends_a_few_at_a_time_and_reports_in_order() {
    let (_file, service, organization, project) = fixture();
    let (running, most) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let (running, most) = (&running, &most);
    let update = |id: i64| async move {
        most.fetch_max(running.fetch_add(1, Ordering::SeqCst) + 1, Ordering::SeqCst);
        // The first ones answer last.
        tokio::time::sleep(Duration::from_millis(60 - id as u64 * 5)).await;
        running.fetch_sub(1, Ordering::SeqCst);
        if id == 3 {
            Err("rejected".to_string())
        } else {
            Ok(updated(id))
        }
    };
    let results = service
        .update_each(&organization, &project, (1..=10).collect(), "test", update)
        .await;
    assert_eq!(
        results.iter().map(|row| row.id).collect::<Vec<_>>(),
        (1..=10).collect::<Vec<_>>()
    );
    let failed: Vec<_> = results.iter().filter(|row| row.error.is_some()).collect();
    assert_eq!(failed.len(), 1);
    assert_eq!(
        (failed[0].id, failed[0].error.as_deref()),
        (3, Some("rejected"))
    );
    assert_eq!(most.load(Ordering::SeqCst), BULK_PARALLEL);
}

#[tokio::test]
async fn read_only_mode_stops_a_bulk_change_that_is_running() {
    let (_file, service, organization, project) = fixture();
    let sent = Mutex::new(Vec::new());
    let (sent, db) = (&sent, &service.db);
    let update = |id: i64| async move {
        sent.lock().unwrap().push(id);
        tokio::time::sleep(Duration::from_millis(20)).await;
        if id == 1 {
            let mut settings = db.get_app_settings().unwrap();
            settings.read_only_validation_mode_enabled = true;
            SettingsService::new(db.clone())
                .update_normalized(settings)
                .unwrap();
        }
        Ok(updated(id))
    };
    let results = service
        .update_each(&organization, &project, (1..=10).collect(), "test", update)
        .await;
    assert_eq!(*sent.lock().unwrap(), [1, 2, 3, 4]);
    for row in &results {
        let stopped = row
            .error
            .as_deref()
            .is_some_and(|message| message.contains("Read-only"));
        assert_eq!(stopped, row.id > 4, "item {}", row.id);
    }
}
