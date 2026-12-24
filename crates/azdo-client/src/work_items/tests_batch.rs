use std::sync::Arc;

use url::Url;
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use crate::auth::PatProvider;
use crate::client::AdoClient;

#[tokio::test]
async fn get_work_items_batch_reads_batches_together_and_keeps_the_order() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/project-1/_apis/wit/workitemsbatch"))
        .respond_with(|request: &wiremock::Request| {
            let body: serde_json::Value = request.body_json().unwrap();
            let ids = body["ids"].as_array().unwrap().clone();
            let items: Vec<_> = ids
                .iter()
                .map(|id| serde_json::json!({ "id": id, "fields": {} }))
                .collect();
            // Earlier batches answer later.
            let delay = 300 - ids[0].as_u64().unwrap() / 5;
            ResponseTemplate::new(200)
                .set_delay(std::time::Duration::from_millis(delay))
                .set_body_json(serde_json::json!({ "value": items }))
        })
        .expect(5)
        .mount(&server)
        .await;

    let ids: Vec<i64> = (1..=1000).collect();
    let client = AdoClient::new("testorg", Arc::new(PatProvider::new("test-pat")))
        .unwrap()
        .with_base_url(Url::parse(&format!("{}/", server.uri())).unwrap());
    let start = std::time::Instant::now();
    let items = client
        .get_work_items_batch("project-1", ids.clone(), vec!["System.Title".to_string()])
        .await
        .unwrap();
    // One after another the five batches would take 1.1 seconds.
    assert!(start.elapsed() < std::time::Duration::from_millis(950));
    assert_eq!(items.iter().map(|item| item.id).collect::<Vec<_>>(), ids);
}
