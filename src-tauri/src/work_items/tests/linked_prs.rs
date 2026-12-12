use std::sync::Arc;

use azdo_client::{AdoClient, PatProvider};
use serde_json::{json, Value};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::super::linked_prs::fetch_status;

fn client(server: &MockServer) -> AdoClient {
    AdoClient::new("org", Arc::new(PatProvider::new("test")))
        .unwrap()
        .with_base_url(url::Url::parse(&format!("{}/", server.uri())).unwrap())
}

fn pr(status: &str, reviewers: Value) -> Value {
    json!({
        "pullRequestId": 42, "title": "Back off on 429", "status": status,
        "creationDate": "2026-01-01T00:00:00Z", "closedDate": "2026-01-03T00:00:00Z",
        "sourceRefName": "refs/heads/fix", "targetRefName": "refs/heads/release/2.4",
        "mergeStatus": "conflicts", "reviewers": reviewers,
        "repository": {"id": "r", "name": "api", "project": {"id": "p", "name": "Demo"}}
    })
}

async fn mount(server: &MockServer, url: &str, body: Value) {
    Mock::given(method("GET"))
        .and(path(url))
        .respond_with(ResponseTemplate::new(200).set_body_json(body))
        .mount(server)
        .await;
}

#[tokio::test]
async fn active_pr_reports_ci_votes_conflicts_and_open_threads() {
    let server = MockServer::start().await;
    let reviewers = json!([
        {"id": "other", "vote": 10, "isRequired": true},
        {"id": "team", "vote": 0, "votedFor": [{"id": "ME", "vote": -5}]}
    ]);
    mount(
        &server,
        "/_apis/git/pullrequests/42",
        pr("active", reviewers),
    )
    .await;
    let base = "/p/_apis/git/repositories/r/pullRequests/42";
    let check = json!({"id": 1, "state": "succeeded", "context": {"name": "lint"}});
    mount(
        &server,
        &format!("{base}/statuses"),
        json!({"value": [check]}),
    )
    .await;
    // A failed build validation is only visible as a policy evaluation.
    let build = json!({"status": "rejected", "configuration": {
        "isEnabled": true, "isBlocking": true,
        "type": {"id": "0609b952-1397-4640-95ec-e00a01b2c241"}}});
    mount(
        &server,
        "/p/_apis/policy/evaluations",
        json!({"value": [build]}),
    )
    .await;
    let user = json!([{"id": 1, "commentType": "text"}]);
    let system = json!([{"id": 1, "commentType": "system"}]);
    mount(
        &server,
        &format!("{base}/threads"),
        json!({"value": [
            {"id": 1, "status": "active", "comments": user},
            {"id": 2, "status": "fixed", "comments": user},
            {"id": 3, "status": "active", "isDeleted": true, "comments": user},
            {"id": 4, "status": "active", "comments": system},
            {"id": 5, "comments": user}
        ]}),
    )
    .await;

    let status = fetch_status(&client(&server), 42, Some("me"), true)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(status.ci_status.as_deref(), Some("failed"));
    assert_eq!(status.open_comment_count, Some(1));
    assert_eq!((status.approvals, status.reviewer_count), (1, 2));
    assert_eq!(status.my_vote_label.as_deref(), Some("Waiting"));
    assert!(status.has_conflicts);
    assert_eq!(status.target_branch, "release/2.4");
}

#[tokio::test]
async fn active_pr_survives_unreadable_ci_and_comments() {
    let server = MockServer::start().await;
    mount(
        &server,
        "/_apis/git/pullrequests/42",
        pr("active", json!([])),
    )
    .await;

    let status = fetch_status(&client(&server), 42, Some("me"), true)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(status.title, "Back off on 429");
    assert_eq!(status.ci_status, None);
    assert_eq!(status.open_comment_count, None);
    assert_eq!(status.my_vote_label, None);
    assert!(!status.approved);
}

#[tokio::test]
async fn completed_pr_needs_one_request_and_keeps_my_vote() {
    let server = MockServer::start().await;
    let reviewers = json!([{"id": "me", "vote": 5, "isRequired": true}]);
    mount(
        &server,
        "/_apis/git/pullrequests/42",
        pr("completed", reviewers),
    )
    .await;

    let status = fetch_status(&client(&server), 42, Some("me"), true)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(status.status, "completed");
    assert_eq!(
        status.my_vote_label.as_deref(),
        Some("Approved w/ Suggestions")
    );
    assert!(status.approved && !status.has_conflicts);
    assert!(status.closed_date.is_some());
    assert_eq!(server.received_requests().await.unwrap().len(), 1);
}

#[tokio::test]
async fn missing_pr_is_none() {
    let server = MockServer::start().await;
    assert!(fetch_status(&client(&server), 42, None, false)
        .await
        .unwrap()
        .is_none());
}
