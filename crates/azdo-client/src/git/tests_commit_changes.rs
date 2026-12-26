use wiremock::matchers::{method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::tests_commits::test_client;

#[tokio::test]
async fn get_commit_changes_reads_the_next_page() {
    let server = MockServer::start().await;
    for (skip, count) in [(0, 100), (100, 1)] {
        let changes: Vec<_> = (skip..skip + count)
            .map(|index| {
                serde_json::json!({
                    "changeType": "edit",
                    "item": { "path": format!("/file-{index}") }
                })
            })
            .collect();
        Mock::given(method("GET"))
            .and(path(
                "/project-1/_apis/git/repositories/repo-1/commits/abc123/changes",
            ))
            .and(query_param("top", "100"))
            .and(query_param("skip", skip.to_string()))
            .respond_with(
                ResponseTemplate::new(200).set_body_json(serde_json::json!({ "changes": changes })),
            )
            .expect(1)
            .mount(&server)
            .await;
    }
    let changes = test_client(&server)
        .await
        .get_commit_changes("project-1", "repo-1", "abc123")
        .await
        .unwrap();
    assert_eq!(changes.len(), 101);
}

#[tokio::test]
async fn get_commit_changes_maps_entries() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/commits/abc123/changes",
        ))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "changeCounts": { "Edit": 1 },
            "changes": [
                {
                    "item": { "path": "/src/main.rs", "isFolder": false },
                    "changeType": "edit"
                },
                {
                    "item": { "path": "/src", "isFolder": true },
                    "changeType": "edit"
                }
            ]
        })))
        .mount(&server)
        .await;

    let changes = test_client(&server)
        .await
        .get_commit_changes("project-1", "repo-1", "abc123")
        .await
        .unwrap();
    assert_eq!(changes.len(), 2);
    assert_eq!(
        changes[0].item.as_ref().unwrap().path.as_deref(),
        Some("/src/main.rs")
    );
}
