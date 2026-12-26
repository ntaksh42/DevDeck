use serde_json::json;

use super::*;

fn detail_json() -> serde_json::Value {
    json!({
        "number": 1,
        "title": "t",
        "state": "open",
        "html_url": "https://github.com/o/r/pull/1",
        "created_at": "2026-10-01T00:00:00Z",
        "head": { "ref": "feature", "sha": "a" },
        "base": { "ref": "main", "sha": "b" },
    })
}

fn detail() -> PullRequestDetail {
    serde_json::from_value(detail_json()).unwrap()
}

fn review(login: &str, state: &str, at: &str) -> ReviewItem {
    serde_json::from_value(json!({
        "id": 1,
        "user": { "login": login },
        "state": state,
        "submitted_at": at,
    }))
    .unwrap()
}

#[test]
fn a_later_comment_keeps_the_approval() {
    let reviews = [
        review("Alice", "APPROVED", "2026-10-01T00:00:00Z"),
        review("Alice", "COMMENTED", "2026-10-02T00:00:00Z"),
        review("Bob", "COMMENTED", "2026-10-01T00:00:00Z"),
        review("Bob", "CHANGES_REQUESTED", "2026-10-02T00:00:00Z"),
        review("Bob", "APPROVED", "2026-10-03T00:00:00Z"),
    ];
    let reviewers = build_reviewers(&detail(), &reviews, "carol");
    let votes: Vec<(&str, i32)> = reviewers
        .iter()
        .map(|r| (r.display_name.as_str(), r.vote))
        .collect();
    assert_eq!(votes, vec![("Alice", 10), ("Bob", 10)]);
}

#[test]
fn recognises_the_user_whatever_the_login_case() {
    let reviewers = build_reviewers(
        &detail(),
        &[review("OctoCat", "APPROVED", "2026-10-01T00:00:00Z")],
        "octocat",
    );
    assert!(reviewers[0].is_me);
    assert!(!is_me(Some("octocat"), ""));
}

#[test]
fn latest_review_states_prefer_a_vote_over_a_later_comment() {
    let reviews = [
        review("alice", "APPROVED", "2026-01-01T00:00:00Z"),
        review("alice", "COMMENTED", "2026-01-02T00:00:00Z"),
        review("bob", "COMMENTED", "2026-01-01T00:00:00Z"),
        review("carol", "CHANGES_REQUESTED", "2026-01-01T00:00:00Z"),
        review("carol", "APPROVED", "2026-01-03T00:00:00Z"),
    ];
    let latest = latest_review_states(&reviews);
    assert_eq!(latest["alice"].0, "APPROVED");
    assert_eq!(latest["bob"].0, "COMMENTED");
    assert_eq!(latest["carol"].0, "APPROVED");
}

#[test]
fn every_resolved_status_resolves_the_thread() {
    // The Resolve buttons send "fixed", as on Azure DevOps.
    for status in ["fixed", "wontFix", "closed", "byDesign"] {
        let mutation = mutations::status_mutation(status);
        assert!(mutation.contains(" resolveReviewThread"), "{status}");
    }
    for status in ["active", "pending"] {
        let mutation = mutations::status_mutation(status);
        assert!(mutation.contains(" unresolveReviewThread"), "{status}");
    }
}

#[tokio::test]
async fn review_parts_are_loaded_in_parallel() {
    use std::time::{Duration, Instant};
    use wiremock::{matchers::path, Mock, MockServer, ResponseTemplate};

    let server = MockServer::start().await;
    let slow = |body: serde_json::Value| {
        ResponseTemplate::new(200)
            .set_body_json(body)
            .set_delay(Duration::from_millis(200))
    };
    let comment = json!({
        "id": 7, "body": "hi", "user": { "login": "bob" },
        "created_at": "2026-10-01T00:00:00Z"
    });
    let threads = json!({ "data": { "repository": { "pullRequest": { "reviewThreads": {
        "pageInfo": { "hasNextPage": false, "endCursor": null },
        "nodes": [{ "isResolved": true, "comments": { "nodes": [{ "databaseId": 7 }] } }]
    } } } } });
    for (route, body) in [
        ("/repos/o/r/pulls/1", detail_json()),
        ("/repos/o/r/pulls/1/reviews", json!([])),
        ("/repos/o/r/issues/1/comments", json!([comment])),
        ("/graphql", threads),
    ] {
        Mock::given(path(route))
            .respond_with(slow(body))
            .expect(1)
            .mount(&server)
            .await;
    }
    let client = GitHubClient::with_base_url("test", &format!("{}/", server.uri())).unwrap();

    let started = Instant::now();
    let review = load_review(&client, "o", "r", 1, "me").await.unwrap();
    let elapsed = started.elapsed();

    println!("review took {elapsed:?}");
    let ids: Vec<i64> = review.threads.iter().map(|thread| thread.id).collect();
    assert_eq!(ids, [-7, 7]);
    assert_eq!(review.threads[0].comments[0].id, -7);
    assert_eq!(review.threads[1].comments[0].id, 7);
    assert!(elapsed < Duration::from_millis(700), "took {elapsed:?}");
}

#[tokio::test]
async fn both_sides_of_a_file_are_loaded_in_parallel() {
    use std::time::{Duration, Instant};
    use wiremock::{matchers::query_param, Mock, MockServer, ResponseTemplate};

    let server = MockServer::start().await;
    for (sha, text) in [("base", "old"), ("head", "new")] {
        Mock::given(query_param("ref", sha))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_string(text)
                    .set_delay(Duration::from_millis(300)),
            )
            .expect(1)
            .mount(&server)
            .await;
    }
    let client = GitHubClient::with_base_url("test", &format!("{}/", server.uri())).unwrap();
    let input = serde_json::from_value(json!({
        "projectId": "o/r", "repositoryId": "o/r", "pullRequestId": 1,
        "filePath": "a.rs", "changeType": "edit",
        "baseCommitId": "base", "targetCommitId": "head"
    }))
    .unwrap();

    let started = Instant::now();
    let diff = file_diff::load_file_diff(&client, input).await.unwrap();
    let elapsed = started.elapsed();

    println!("file diff took {elapsed:?}");
    assert_eq!(diff.base_content.as_deref(), Some("old"));
    assert_eq!(diff.target_content.as_deref(), Some("new"));
    assert!(elapsed < Duration::from_millis(550), "took {elapsed:?}");
}
