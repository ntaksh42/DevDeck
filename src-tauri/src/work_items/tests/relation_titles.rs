use azdo_client::WorkItemRelation;
use serde_json::json;
use wiremock::matchers::method;
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::super::*;
use super::test_client;

fn organization() -> Organization {
    Organization {
        id: "contoso".to_string(),
        name: "contoso".to_string(),
        display_name: None,
        base_url: "https://dev.azure.com/contoso".to_string(),
        auth_provider: "pat".to_string(),
        credential_key: "azdodeck:org:contoso:pat".to_string(),
        authenticated_user_id: None,
        created_at: String::new(),
        updated_at: String::new(),
        authenticated_user_display_name: None,
        authenticated_user_unique_name: None,
        provider_kind: "azdo".to_string(),
    }
}

async fn resolve(defer_titles: bool) -> (Vec<WorkItemRelationSummary>, usize) {
    let server = MockServer::start().await;
    let item = json!({"id": 7, "fields": {
        "System.Title": "Parent item", "System.State": "Active",
        "System.WorkItemType": "Feature", "System.TeamProject": "Demo"}});
    Mock::given(method("POST"))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(json!({"count": 1, "value": [item]})),
        )
        .mount(&server)
        .await;
    let file = tempfile::NamedTempFile::new().unwrap();
    let service = WorkItemService::new(AppDatabase::new(file.path().to_path_buf()), SecretStore);
    let raw = vec![WorkItemRelation {
        rel: "System.LinkTypes.Hierarchy-Reverse".to_string(),
        url: "https://dev.azure.com/contoso/_apis/wit/workItems/7".to_string(),
        attributes: None,
    }];
    let relations = service
        .resolve_preview_relations(
            &test_client(&server).await,
            &organization(),
            "p",
            "Demo",
            raw,
            defer_titles,
        )
        .await;
    let requests = server.received_requests().await.unwrap().len();
    (relations, requests)
}

#[tokio::test]
async fn related_items_come_with_their_titles() {
    let (relations, requests) = resolve(false).await;
    assert_eq!(requests, 1);
    assert_eq!(relations[0].title.as_deref(), Some("Parent item"));
}

#[tokio::test]
async fn deferred_titles_cost_no_request_and_keep_the_links() {
    let (relations, requests) = resolve(true).await;
    assert_eq!(requests, 0);
    assert_eq!(relations.len(), 1);
    assert_eq!(relations[0].id, 7);
    assert_eq!(relations[0].relation_type, "Parent");
    assert_eq!(relations[0].title, None);
    assert!(relations[0].web_url.as_deref().unwrap().ends_with("/7"));
}
