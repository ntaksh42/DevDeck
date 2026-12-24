use azdo_client::{AdoClient, GitThread};

use crate::error::Result;

use super::helpers::root_comment_id;
use super::PrLocator;

/// Replies to a thread and returns it with the new comment.
pub(super) async fn reply_to_thread(
    client: &AdoClient,
    pr: &PrLocator,
    thread_id: i64,
    content: &str,
) -> Result<GitThread> {
    // Fetch just this thread to find its root comment (the reply parent)
    // instead of trusting a client-supplied id.
    let mut thread = client
        .get_pull_request_thread(
            &pr.project_id,
            &pr.repository_id,
            pr.pull_request_id,
            thread_id,
        )
        .await?;
    let comment = client
        .add_pull_request_comment(
            &pr.project_id,
            &pr.repository_id,
            pr.pull_request_id,
            thread_id,
            root_comment_id(&thread),
            content,
        )
        .await?;
    // Reading the thread again could fail after the reply was posted; the user
    // would see an error, send it again and leave a duplicate.
    thread.comments.get_or_insert_default().push(comment);
    Ok(thread)
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use azdo_client::{PatProvider, RetryPolicy};
    use serde_json::json;
    use wiremock::matchers::{body_partial_json, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    #[tokio::test]
    async fn a_posted_reply_is_not_reported_as_a_failure() {
        let server = MockServer::start().await;
        let client = AdoClient::new("test", Arc::new(PatProvider::new("test")))
            .unwrap()
            .with_retry_policy(RetryPolicy::no_retries())
            .with_base_url(format!("{}/", server.uri()).parse().unwrap());
        let thread = "/p/_apis/git/repositories/r/pullRequests/1/threads/5";
        // Only the first read of the thread succeeds.
        Mock::given(method("GET"))
            .and(path(thread))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "id": 5, "status": "active",
                "comments": [{ "id": 1, "parentCommentId": 0, "content": "root" }]
            })))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path(format!("{thread}/comments")))
            .and(body_partial_json(
                json!({ "parentCommentId": 1, "content": "done" }),
            ))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({
                "id": 2, "parentCommentId": 1, "content": "done"
            })))
            .expect(1)
            .mount(&server)
            .await;
        let pr = PrLocator {
            organization_id: None,
            project_id: "p".into(),
            repository_id: "r".into(),
            pull_request_id: 1,
        };

        let thread = reply_to_thread(&client, &pr, 5, "done").await.unwrap();

        let ids: Vec<i64> = thread.comments.unwrap().iter().map(|c| c.id).collect();
        assert_eq!(ids, [1, 2]);
        assert_eq!(server.received_requests().await.unwrap().len(), 2);
    }
}
