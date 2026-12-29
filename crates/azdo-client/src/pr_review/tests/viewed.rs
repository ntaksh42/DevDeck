use serde_json::{json, Value};
use wiremock::matchers::{body_json, body_partial_json, method, path, query_param};
use wiremock::{Mock, MockBuilder, MockServer, ResponseTemplate};

use super::test_client;
use crate::pr_review::ViewedFile;

const PROVIDER: &str = "ms.vss-code-web.pr-detail-visit-data-provider";

fn endpoint() -> MockBuilder {
    Mock::given(method("POST"))
        .and(path("/_apis/Contribution/HierarchyQuery"))
        .and(query_param("api-version", "7.1-preview.1"))
}

fn visit(viewed_state: Value) -> ResponseTemplate {
    let visit = json!({ "lastVisitedDate": "2026-12-29T00:00:00Z", "viewedState": viewed_state });
    ResponseTemplate::new(200)
        .set_body_json(json!({ "dataProviders": { PROVIDER: { "visit": visit } } }))
}

fn file(path: &str, blob: Option<&str>) -> ViewedFile {
    ViewedFile::new(path.to_string(), blob).unwrap()
}

#[tokio::test]
async fn reads_the_marks_saved_as_text() {
    let server = MockServer::start().await;
    let state = json!({ "hashes": {
        "1@8988D163@/src/a@b.cs": 2,
        "1@00000000@/gone.cs": 2,
        "1@AAAAAAAA@/other.cs": 1,
        "9@AAAAAAAA@/future.cs": 2,
        "unreadable": 2,
    } });
    endpoint()
        .and(body_json(json!({
            "contributionIds": [PROVIDER],
            "dataProviderContext": { "properties": { "repositoryId": "repo-1", "pullRequestId": 42 } },
        })))
        .respond_with(visit(json!(state.to_string())))
        .mount(&server)
        .await;
    let mut files = test_client(&server)
        .await
        .list_pull_request_viewed_files("repo-1", 42)
        .await
        .unwrap();
    files.sort_by(|a, b| a.path.cmp(&b.path));
    assert_eq!(
        files,
        [
            file("/gone.cs", None),
            file("/src/a@b.cs", Some("8988D163"))
        ]
    );
}

#[tokio::test]
async fn a_pull_request_never_marked_has_no_marks() {
    let server = MockServer::start().await;
    endpoint()
        .respond_with(visit(Value::Null))
        .mount(&server)
        .await;
    let client = test_client(&server).await;
    let files = client.list_pull_request_viewed_files("repo-1", 42).await;
    assert!(files.unwrap().is_empty());
}

#[tokio::test]
async fn marks_with_the_spelling_given_and_clears_both() {
    let server = MockServer::start().await;
    let changes = |status: i64, hashes: Value| {
        body_partial_json(json!({ "dataProviderContext": { "properties": {
            "modifyViewedStatus": status, "modifyHashes": hashes,
        } } }))
    };
    endpoint()
        .and(changes(
            2,
            json!(["1@8988D163@/a.cs", "1@00000000@/gone.cs"]),
        ))
        .respond_with(visit(Value::Null))
        .expect(1)
        .mount(&server)
        .await;
    endpoint()
        .and(changes(
            1,
            json!([
                "1@8988D163@/a.cs",
                "1@8988d163@/a.cs",
                "1@00000000@/gone.cs"
            ]),
        ))
        .respond_with(visit(Value::Null))
        .expect(1)
        .mount(&server)
        .await;
    let client = test_client(&server).await;
    let files = [
        file("/a.cs", Some("8988D1635C1F0000")),
        file("/gone.cs", None),
    ];
    for viewed in [true, false] {
        client
            .set_pull_request_files_viewed("repo-1", 42, &files, viewed)
            .await
            .unwrap();
    }
    assert!(ViewedFile::new("/a.cs".into(), Some("short")).is_none());
}

#[tokio::test]
async fn an_answer_without_a_visit_is_a_failure() {
    let server = MockServer::start().await;
    let refused = json!({ "dataProviderExceptions": { PROVIDER: { "message": "Out of range" } } });
    endpoint()
        .respond_with(ResponseTemplate::new(200).set_body_json(refused))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    endpoint()
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({})))
        .mount(&server)
        .await;
    let client = test_client(&server).await;
    let files = [file("/a.cs", None)];
    let refused = client
        .set_pull_request_files_viewed("repo-1", 42, &files, true)
        .await
        .unwrap_err();
    assert!(refused.to_string().contains("Out of range"));
    let missing = client.list_pull_request_viewed_files("repo-1", 42).await;
    assert!(missing.is_err());
}
