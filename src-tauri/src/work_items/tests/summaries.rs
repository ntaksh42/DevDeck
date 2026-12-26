use serde_json::json;
use wiremock::matchers::method;
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::super::*;
use super::relation_titles::organization;
use super::test_client;

#[tokio::test]
async fn summaries_carry_the_further_fields_asked_for() {
    let server = MockServer::start().await;
    let item = |id: i64, description: Option<&str>| {
        json!({"id": id, "fields": {
            "System.Title": format!("Item {id}"), "System.State": "Active",
            "System.WorkItemType": "Bug", "System.TeamProject": "Demo",
            "System.Description": description}})
    };
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "count": 2,
            "value": [item(7, None), item(8, Some("<p>Why</p>"))]})))
        .mount(&server)
        .await;
    let file = tempfile::NamedTempFile::new().unwrap();
    let service = WorkItemService::new(AppDatabase::new(file.path().to_path_buf()), SecretStore);
    let items = service
        .summaries_with_client(
            &test_client(&server).await,
            &organization(),
            GetWorkItemSummariesInput {
                organization_id: None,
                ids: vec![8, 7],
                extra_fields: Some(vec!["System.Description".to_string()]),
            },
        )
        .await
        .unwrap();

    assert_eq!(items.iter().map(|item| item.id).collect::<Vec<_>>(), [8, 7]);
    let field = &items[0].extra_fields[0];
    assert_eq!(field.reference_name, "System.Description");
    assert_eq!(field.value.as_deref(), Some("<p>Why</p>"));

    let requests = server.received_requests().await.unwrap();
    let batch = requests
        .iter()
        .find(|request| request.method.as_str() == "POST")
        .unwrap();
    let body: serde_json::Value = serde_json::from_slice(&batch.body).unwrap();
    let fields = body["fields"].as_array().unwrap();
    assert!(fields.contains(&json!("System.Description")));
    assert!(fields.contains(&json!("System.Title")));
}
