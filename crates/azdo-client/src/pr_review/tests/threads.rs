use wiremock::matchers::{body_partial_json, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::test_client;
use crate::error::AdoError;
use crate::pr_review::NewThreadContext;

#[tokio::test]
async fn get_pull_request_detail_maps_description_and_reviewers() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullrequests/42",
        ))
        .and(query_param("api-version", "7.1-preview"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "pullRequestId": 42,
            "title": "Add dashboard",
            "description": "This PR adds the dashboard.",
            "status": "active",
            "creationDate": "2026-05-24T00:00:00Z",
            "sourceRefName": "refs/heads/feature/dashboard",
            "targetRefName": "refs/heads/main",
            "createdBy": { "displayName": "Author", "uniqueName": "author@example.com" },
            "reviewers": [
                { "id": "user-42", "displayName": "Me", "vote": 10, "isRequired": true }
            ],
            "isDraft": false
        })))
        .mount(&server)
        .await;

    let detail = test_client(&server)
        .await
        .get_pull_request_detail("project-1", "repo-1", 42)
        .await
        .unwrap();
    assert_eq!(
        detail.description.as_deref(),
        Some("This PR adds the dashboard.")
    );
    assert_eq!(detail.reviewers.as_ref().unwrap()[0].vote, 10);
}

#[tokio::test]
async fn list_pull_request_threads_maps_context_and_comments() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads",
        ))
        .and(query_param("api-version", "7.1-preview"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "count": 1,
            "value": [{
                "id": 7,
                "status": "active",
                "threadContext": {
                    "filePath": "/src/app.ts",
                    "rightFileStart": { "line": 12, "offset": 1 }
                },
                "comments": [{
                    "id": 1,
                    "parentCommentId": 0,
                    "content": "Please rename this.",
                    "commentType": "text",
                    "author": { "displayName": "Reviewer" },
                    "publishedDate": "2026-06-01T00:00:00Z"
                }]
            }]
        })))
        .mount(&server)
        .await;

    let threads = test_client(&server)
        .await
        .list_pull_request_threads("project-1", "repo-1", 42)
        .await
        .unwrap();
    assert_eq!(threads.len(), 1);
    assert_eq!(
        threads[0]
            .thread_context
            .as_ref()
            .unwrap()
            .file_path
            .as_deref(),
        Some("/src/app.ts")
    );
    assert_eq!(
        threads[0]
            .thread_context
            .as_ref()
            .unwrap()
            .right_file_start
            .as_ref()
            .unwrap()
            .line,
        12
    );
    assert_eq!(
        threads[0].comments.as_ref().unwrap()[0].content.as_deref(),
        Some("Please rename this.")
    );
}

#[tokio::test]
async fn create_pull_request_thread_posts_content_and_context() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads",
        ))
        .and(body_partial_json(serde_json::json!({
            "comments": [{ "parentCommentId": 0, "content": "New comment", "commentType": 1 }],
            "threadContext": {
                "filePath": "/src/app.ts",
                "rightFileStart": { "line": 12, "offset": 1 }
            }
        })))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": 9,
            "status": "active",
            "comments": [{ "id": 1, "parentCommentId": 0, "content": "New comment" }]
        })))
        .mount(&server)
        .await;

    let thread = test_client(&server)
        .await
        .create_pull_request_thread(
            "project-1",
            "repo-1",
            42,
            "New comment",
            Some(NewThreadContext {
                file_path: "/src/app.ts".to_string(),
                right_line: Some(12),
                right_line_end: None,
                right_offset: None,
                right_offset_end: None,
                left_line: None,
                left_line_end: None,
                left_offset: None,
                left_offset_end: None,
                ..Default::default()
            }),
        )
        .await
        .unwrap();
    assert_eq!(thread.id, 9);
}

#[tokio::test]
async fn create_pull_request_thread_anchors_on_left_side() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads",
        ))
        .and(body_partial_json(serde_json::json!({
            "threadContext": {
                "filePath": "/src/app.ts",
                "leftFileStart": { "line": 7, "offset": 1 }
            }
        })))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": 11,
            "status": "active",
            "comments": [{ "id": 1, "parentCommentId": 0, "content": "On the old line" }]
        })))
        .mount(&server)
        .await;

    let thread = test_client(&server)
        .await
        .create_pull_request_thread(
            "project-1",
            "repo-1",
            42,
            "On the old line",
            Some(NewThreadContext {
                file_path: "/src/app.ts".to_string(),
                right_line: None,
                right_line_end: None,
                right_offset: None,
                right_offset_end: None,
                left_line: Some(7),
                left_line_end: None,
                left_offset: None,
                left_offset_end: None,
                ..Default::default()
            }),
        )
        .await
        .unwrap();
    assert_eq!(thread.id, 11);
}

#[tokio::test]
async fn add_pull_request_comment_posts_reply() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads/7/comments",
        ))
        .and(body_partial_json(serde_json::json!({
            "parentCommentId": 1,
            "content": "Done."
        })))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": 2,
            "parentCommentId": 1,
            "content": "Done."
        })))
        .mount(&server)
        .await;

    let comment = test_client(&server)
        .await
        .add_pull_request_comment("project-1", "repo-1", 42, 7, 1, "Done.")
        .await
        .unwrap();
    assert_eq!(comment.id, 2);
}

#[tokio::test]
async fn update_pull_request_comment_patches_content() {
    let server = MockServer::start().await;
    Mock::given(method("PATCH"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads/7/comments/2",
        ))
        .and(body_partial_json(
            serde_json::json!({ "content": "Edited." }),
        ))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": 2,
            "parentCommentId": 1,
            "content": "Edited."
        })))
        .mount(&server)
        .await;

    let comment = test_client(&server)
        .await
        .update_pull_request_comment("project-1", "repo-1", 42, 7, 2, "Edited.")
        .await
        .unwrap();
    assert_eq!(comment.content.as_deref(), Some("Edited."));
}

#[tokio::test]
async fn delete_pull_request_comment_issues_delete() {
    let server = MockServer::start().await;
    Mock::given(method("DELETE"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads/7/comments/2",
        ))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;

    test_client(&server)
        .await
        .delete_pull_request_comment("project-1", "repo-1", 42, 7, 2)
        .await
        .unwrap();
}

#[tokio::test]
async fn update_pull_request_thread_status_patches_status() {
    let server = MockServer::start().await;
    Mock::given(method("PATCH"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads/7",
        ))
        .and(body_partial_json(serde_json::json!({ "status": "closed" })))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": 7,
            "status": "closed",
            "comments": []
        })))
        .mount(&server)
        .await;

    let thread = test_client(&server)
        .await
        .update_pull_request_thread_status("project-1", "repo-1", 42, 7, "closed")
        .await
        .unwrap();
    assert_eq!(thread.status.as_deref(), Some("closed"));
}

#[tokio::test]
async fn create_pull_request_thread_supports_multiline_and_file_level() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads",
        ))
        .and(body_partial_json(serde_json::json!({
            "threadContext": {
                "filePath": "/src/app.ts",
                "rightFileStart": { "line": 10, "offset": 5 },
                "rightFileEnd": { "line": 14, "offset": 18 }
            }
        })))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": 21,
            "status": "active",
            "comments": [{ "id": 1, "parentCommentId": 0, "content": "Range note" }]
        })))
        .mount(&server)
        .await;

    let thread = test_client(&server)
        .await
        .create_pull_request_thread(
            "project-1",
            "repo-1",
            42,
            "Range note",
            Some(NewThreadContext {
                file_path: "/src/app.ts".to_string(),
                right_line: Some(10),
                right_line_end: Some(14),
                right_offset: Some(5),
                right_offset_end: Some(18),
                left_line: None,
                left_line_end: None,
                left_offset: None,
                left_offset_end: None,
                ..Default::default()
            }),
        )
        .await
        .unwrap();
    assert_eq!(thread.id, 21);
}

#[tokio::test]
async fn like_and_unlike_pull_request_comment_hit_likes_endpoint() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads/7/comments/2/likes",
        ))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;
    Mock::given(method("DELETE"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads/7/comments/2/likes",
        ))
        .respond_with(ResponseTemplate::new(204))
        .mount(&server)
        .await;

    let client = test_client(&server).await;
    client
        .like_pull_request_comment("project-1", "repo-1", 42, 7, 2)
        .await
        .unwrap();
    client
        .unlike_pull_request_comment("project-1", "repo-1", 42, 7, 2)
        .await
        .unwrap();
}

#[tokio::test]
async fn a_like_answered_with_something_else_than_json_is_an_error() {
    for (body, liked) in [
        ("", true),
        ("{}", true),
        ("<html>error</html>", false),
        ("{broken", false),
    ] {
        // `MockServer::start` hands the server to another test afterwards, whose
        // request could then reuse a connection that ends with this test.
        let server = MockServer::builder().start().await;
        Mock::given(method("POST"))
            .respond_with(ResponseTemplate::new(200).set_body_string(body))
            .mount(&server)
            .await;
        let result = test_client(&server)
            .await
            .like_pull_request_comment("project-1", "repo-1", 42, 7, 2)
            .await;
        match result {
            Ok(()) => assert!(liked, "{body}"),
            Err(error) => assert!(
                !liked && matches!(error, AdoError::Parse(_)),
                "{body}: {error}"
            ),
        }
    }
}

#[tokio::test]
async fn create_thread_names_the_iterations_the_lines_belong_to() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads",
        ))
        .and(body_partial_json(serde_json::json!({
            "pullRequestThreadContext": {
                "changeTrackingId": 3,
                "iterationContext": { "firstComparingIteration": 2, "secondComparingIteration": 2 }
            }
        })))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "id": 12,
            "comments": [{ "id": 1, "content": "Old version" }]
        })))
        .expect(1)
        .mount(&server)
        .await;
    let context = NewThreadContext {
        file_path: "/src/app.ts".to_string(),
        right_line: Some(5),
        iteration: Some(crate::NewThreadIteration {
            compare_to: 0,
            iteration_id: 2,
            change_tracking_id: 3,
        }),
        ..Default::default()
    };
    test_client(&server)
        .await
        .create_pull_request_thread("project-1", "repo-1", 42, "Old version", Some(context))
        .await
        .unwrap();
}

#[tokio::test]
async fn list_threads_at_an_iteration_reads_the_original_position() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path(
            "/project-1/_apis/git/repositories/repo-1/pullRequests/42/threads",
        ))
        .and(wiremock::matchers::query_param("$iteration", "4"))
        .and(wiremock::matchers::query_param("$baseIteration", "4"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({ "value": [{
            "id": 7,
            "threadContext": { "filePath": "/a.ts", "rightFileStart": { "line": 20, "offset": 1 } },
            "pullRequestThreadContext": {
                "iterationContext": { "firstComparingIteration": 1, "secondComparingIteration": 1 },
                "trackingCriteria": {
                    "origFilePath": "/old.ts",
                    "origRightFileStart": { "line": 9, "offset": 1 }
                }
            }
        }]})))
        .mount(&server)
        .await;
    let threads = test_client(&server)
        .await
        .list_pull_request_threads_at("project-1", "repo-1", 42, 4)
        .await
        .unwrap();
    let context = threads[0].pull_request_thread_context.as_ref().unwrap();
    let version = context.iteration_context.unwrap();
    assert_eq!(version.second_comparing_iteration, 1);
    let original = context.tracking_criteria.as_ref().unwrap();
    assert_eq!(original.orig_right_file_start.as_ref().unwrap().line, 9);
}
