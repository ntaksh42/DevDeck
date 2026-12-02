use serde_json::json;
use wiremock::matchers::{body_json, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use crate::db::{AppDatabase, OrganizationDraft};
use crate::secrets::SecretStore;
use crate::work_items::tests::test_client;

use super::*;

#[tokio::test]
async fn bulk_tags_rejects_a_stale_snapshot_without_skipping_other_items() {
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
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/project/_apis/wit/workitemsbatch"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "value": [
                {"id": 7, "rev": 4, "fields": {"System.Tags": "keep-first"}},
                {"id": 9, "rev": 2, "fields": {"System.Tags": "keep-other"}}
            ]
        })))
        .mount(&server)
        .await;
    Mock::given(method("PATCH"))
        .and(path("/project/_apis/wit/workItems/7"))
        .and(body_json(json!([
            {"op": "test", "path": "/rev", "value": 4},
            {"op": "add", "path": "/fields/System.Tags", "value": "keep-first; new"}
        ])))
        .respond_with(ResponseTemplate::new(409))
        .mount(&server)
        .await;
    Mock::given(method("PATCH"))
        .and(path("/project/_apis/wit/workItems/7"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "id": 7, "rev": 6, "fields": {"System.Tags": "keep-first; new"}
        })))
        .mount(&server)
        .await;
    Mock::given(method("PATCH"))
        .and(path("/project/_apis/wit/workItems/8"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"id": 8})))
        .expect(0)
        .mount(&server)
        .await;
    Mock::given(method("PATCH"))
        .and(path("/project/_apis/wit/workItems/9"))
        .and(body_json(json!([
            {"op": "test", "path": "/rev", "value": 2},
            {"op": "add", "path": "/fields/System.Tags", "value": "keep-other; new"}
        ])))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "id": 9, "rev": 3, "fields": {"System.Tags": "keep-other; new"}
        })))
        .mount(&server)
        .await;

    let client = test_client(&server).await;
    let results = service
        .apply_tag_updates(
            &client,
            &organization,
            &project,
            vec![7, 8, 9],
            &["new".into()],
            &[],
        )
        .await
        .unwrap();
    assert_eq!(
        results.iter().map(|item| item.id).collect::<Vec<_>>(),
        [7, 8, 9]
    );
    assert!(results[0]
        .error
        .as_deref()
        .is_some_and(|message| message.contains("409")));
    assert!(results[1].error.is_some());
    assert_eq!(results[2].error, None);
}
