use serde_json::json;

use crate::client::AdoClient;
use crate::error::Result;

impl AdoClient {
    /// Adds a "like" by the signed-in user to a pull request thread comment.
    pub async fn like_pull_request_comment(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        thread_id: i64,
        comment_id: i64,
    ) -> Result<()> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/threads/{thread_id}/comments/{comment_id}/likes"
        );
        // Azure DevOps returns 204 No Content on like creation in some versions.
        self.post_json_ignoring_body(&path, &[("api-version", "7.1-preview")], &json!({}))
            .await
    }

    /// Removes the signed-in user's "like" from a pull request thread comment.
    pub async fn unlike_pull_request_comment(
        &self,
        project_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        thread_id: i64,
        comment_id: i64,
    ) -> Result<()> {
        let path = format!(
            "{project_id}/_apis/git/repositories/{repository_id}/pullRequests/{pull_request_id}/threads/{thread_id}/comments/{comment_id}/likes"
        );
        self.delete(&path, &[("api-version", "7.1-preview")]).await
    }
}
