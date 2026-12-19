//! Committing one edited file straight to a branch (`POST .../pushes`).

use base64::Engine;
use serde::Deserialize;
use serde_json::json;

use crate::client::AdoClient;
use crate::error::{AdoError, Result};

/// One file's new content, to be committed on top of `old_object_id`.
#[derive(Debug, Clone)]
pub struct FileEditPush<'a> {
    /// Full ref name, e.g. `refs/heads/feature/x`.
    pub ref_name: &'a str,
    /// The branch tip the edit was made on; the push is refused when it moved.
    pub old_object_id: &'a str,
    pub path: &'a str,
    pub content: &'a [u8],
    pub comment: &'a str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PushedCommit {
    commit_id: String,
}

#[derive(Debug, Deserialize)]
struct PushResponse {
    #[serde(default)]
    commits: Vec<PushedCommit>,
}

impl AdoClient {
    /// Commits the edit and returns the new commit's id.
    pub async fn push_file_edit(
        &self,
        project_id: &str,
        repository_id: &str,
        edit: FileEditPush<'_>,
    ) -> Result<String> {
        let path = format!("{project_id}/_apis/git/repositories/{repository_id}/pushes");
        let body = json!({
            "refUpdates": [{ "name": edit.ref_name, "oldObjectId": edit.old_object_id }],
            "commits": [{
                "comment": edit.comment,
                "changes": [{
                    "changeType": "edit",
                    "item": { "path": edit.path },
                    // Raw bytes, so the encoding, BOM and line endings survive.
                    "newContent": {
                        "content": base64::engine::general_purpose::STANDARD.encode(edit.content),
                        "contentType": "base64encoded"
                    }
                }]
            }]
        });
        let response: PushResponse = self
            .post_json(&path, &[("api-version", "7.1")], &body)
            .await?;
        response
            .commits
            .into_iter()
            .next()
            .map(|commit| commit.commit_id)
            .ok_or_else(|| AdoError::api(502, "the push returned no commit".into()))
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use wiremock::matchers::{body_partial_json, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::FileEditPush;
    use crate::auth::PatProvider;
    use crate::client::AdoClient;

    #[tokio::test]
    async fn push_file_edit_commits_raw_bytes_on_the_given_tip() {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/p/_apis/git/repositories/r/pushes"))
            .and(body_partial_json(serde_json::json!({
                "refUpdates": [{ "name": "refs/heads/x", "oldObjectId": "tip" }],
                "commits": [{ "comment": "Apply", "changes": [{
                    "changeType": "edit", "item": { "path": "/a.txt" },
                    "newContent": { "content": "YQ0K", "contentType": "base64encoded" }
                }]}]
            })))
            .respond_with(ResponseTemplate::new(201).set_body_json(
                serde_json::json!({ "pushId": 1, "commits": [{ "commitId": "new" }] }),
            ))
            .expect(1)
            .mount(&server)
            .await;
        let client = AdoClient::new("test", Arc::new(PatProvider::new("test")))
            .unwrap()
            .with_base_url(format!("{}/", server.uri()).parse().unwrap());
        let edit = FileEditPush {
            ref_name: "refs/heads/x",
            old_object_id: "tip",
            path: "/a.txt",
            content: b"a\r\n",
            comment: "Apply",
        };
        assert_eq!(client.push_file_edit("p", "r", edit).await.unwrap(), "new");
    }
}
