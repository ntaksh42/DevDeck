use std::sync::Arc;

use url::Url;
use wiremock::matchers::{body_json, header, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

use crate::auth::PatProvider;
use crate::client::AdoClient;

async fn test_client(server: &MockServer) -> AdoClient {
    let base_url = Url::parse(&format!("{}/", server.uri())).unwrap();
    AdoClient::new("testorg", Arc::new(PatProvider::new("test-pat")))
        .unwrap()
        .with_base_url(base_url)
}

#[tokio::test]
async fn create_work_item_posts_patch_document_with_patch_content_type() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/project-1/_apis/wit/workitems/$User%20Story"))
        .and(query_param("api-version", "7.1-preview"))
        .and(header("Content-Type", "application/json-patch+json"))
        .and(body_json(serde_json::json!([
            {
                "op": "add",
                "path": "/fields/System.Title",
                "value": "New story"
            },
            {
                "op": "add",
                "path": "/fields/System.Tags",
                "value": "ui; backlog"
            },
            {
                "op": "add",
                "path": "/relations/-",
                "value": {
                    "rel": "System.LinkTypes.Hierarchy-Reverse",
                    "url": "https://dev.azure.com/org/_apis/wit/workItems/7"
                }
            }
        ])))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": 42,
            "fields": {
                "System.Title": "New story",
                "System.State": "New",
                "System.WorkItemType": "User Story"
            }
        })))
        .mount(&server)
        .await;

    let item = test_client(&server)
        .await
        .create_work_item(
            "project-1",
            "User Story",
            &[
                ("System.Title".to_string(), serde_json::json!("New story")),
                ("System.Tags".to_string(), serde_json::json!("ui; backlog")),
            ],
            &[(
                "System.LinkTypes.Hierarchy-Reverse",
                "https://dev.azure.com/org/_apis/wit/workItems/7".to_string(),
            )],
        )
        .await
        .unwrap();

    assert_eq!(item.id, 42);
    assert_eq!(item.fields["System.State"].as_str(), Some("New"));
}
