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

#[tokio::test]
async fn threads_take_both_ends_of_a_range_from_one_revision() {
    use wiremock::{matchers::path, Mock, MockServer, ResponseTemplate};

    let node = |id: i64, lines: [Option<i64>; 4]| {
        let [start, line, original_start, original_line] = lines;
        json!({
            "isResolved": false, "diffSide": "RIGHT",
            "startLine": start, "originalStartLine": original_start,
            "comments": { "nodes": [{ "databaseId": id, "line": line, "originalLine": original_line }] }
        })
    };
    let server = MockServer::start().await;
    Mock::given(path("/graphql"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({
            "data": { "repository": { "pullRequest": { "reviewThreads": {
                "pageInfo": { "hasNextPage": false, "endCursor": null },
                "nodes": [
                    node(1, [None, Some(10), Some(20), Some(25)]),
                    node(2, [Some(8), Some(10), Some(20), Some(25)]),
                    node(3, [Some(8), None, Some(20), Some(25)]),
                    node(4, [Some(10), Some(10), None, Some(25)]),
                ]
            } } } }
        })))
        .mount(&server)
        .await;
    let client = GitHubClient::with_base_url("test", &format!("{}/", server.uri())).unwrap();

    let threads = fetch_review_threads(&client, "o", "r", 1, "me")
        .await
        .unwrap();
    let ranges: Vec<_> = threads
        .iter()
        .map(|thread| (thread.right_line, thread.right_line_end))
        .collect();
    assert_eq!(
        ranges,
        [
            (Some(10), None),
            (Some(8), Some(10)),
            (Some(20), Some(25)),
            (Some(10), None),
        ]
    );
}

#[test]
fn a_posted_comment_takes_both_ends_of_its_range_from_one_revision() {
    let thread = |side: &str| {
        let comment = serde_json::from_value(json!({
            "id": 1, "created_at": "2026-10-01T00:00:00Z", "side": side,
            "line": 10, "original_start_line": 20, "original_line": 25
        }))
        .unwrap();
        mutations::review_comment_thread(comment, "me")
    };
    let right = thread("RIGHT");
    assert_eq!((right.right_line, right.right_line_end), (Some(10), None));
    let left = thread("LEFT");
    assert_eq!((left.left_line, left.left_line_end), (Some(10), None));
}

#[tokio::test]
async fn a_reply_to_a_conversation_comment_is_refused_and_posts_nothing() {
    use wiremock::{matchers::any, Mock, MockServer, ResponseTemplate};

    let server = MockServer::start().await;
    Mock::given(any())
        .respond_with(ResponseTemplate::new(201).set_body_json(json!({
            "id": 9, "body": "hi", "created_at": "2026-10-01T00:00:00Z"
        })))
        .expect(1)
        .mount(&server)
        .await;
    let client = GitHubClient::with_base_url("test", &format!("{}/", server.uri())).unwrap();
    let input = |thread_id: Option<i64>| {
        serde_json::from_value(json!({
            "projectId": "o/r", "repositoryId": "o/r", "pullRequestId": 1,
            "threadId": thread_id, "content": "hi"
        }))
        .unwrap()
    };

    let error = mutations::post_comment_with(&client, "me", input(Some(-7)))
        .await
        .unwrap_err();
    assert!(matches!(error, AppError::InvalidInput(_)), "{error}");
    // Without a thread it is a new conversation comment.
    let thread = mutations::post_comment_with(&client, "me", input(None))
        .await
        .unwrap();
    assert_eq!(thread.id, -9);
}
