//! The "Viewed" marks of the pull request page. Azure DevOps has no documented
//! API for them, so this goes through the data provider that the page itself
//! uses. Each mark is the key `1@<first 8 of the blob id>@<path>`.

use serde::Deserialize;
use serde_json::{json, Value};

use crate::client::AdoClient;
use crate::error::{AdoError, Result};

const PROVIDER: &str = "ms.vss-code-web.pr-detail-visit-data-provider";
const PATH: &str = "_apis/Contribution/HierarchyQuery";
const QUERY: &[(&str, &str)] = &[("api-version", "7.1-preview.1")];
/// Marks sent in one request.
const MAX_MARKS: usize = 200;
const VIEWED: i64 = 2;
const NOT_VIEWED: i64 = 1;
/// Stands for the blob id of a deleted file.
const NO_BLOB: &str = "00000000";

/// A file marked as viewed, at one version of its content.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ViewedFile {
    pub path: String,
    /// The first 8 characters of the blob id. `None` for a deleted file.
    pub blob_prefix: Option<String>,
}

impl ViewedFile {
    /// `None` when the blob id is too short to name the content.
    pub fn new(path: String, blob_id: Option<&str>) -> Option<Self> {
        let blob_prefix = match blob_id {
            Some(id) => Some(id.get(..8)?.to_string()),
            None => None,
        };
        Some(Self { path, blob_prefix })
    }

    fn key(&self) -> String {
        let blob = self.blob_prefix.as_deref().unwrap_or(NO_BLOB);
        format!("1@{blob}@{}", self.path)
    }

    /// Every spelling the mark may be saved under: the service keeps the case
    /// it was sent, and its APIs do not all write a blob id in the same case.
    fn keys_to_clear(&self) -> Vec<String> {
        let mut keys = vec![self.key()];
        if let Some(blob) = &self.blob_prefix {
            for blob in [blob.to_ascii_uppercase(), blob.to_ascii_lowercase()] {
                let key = format!("1@{blob}@{}", self.path);
                if !keys.contains(&key) {
                    keys.push(key);
                }
            }
        }
        keys
    }

    fn parse(key: &str) -> Option<Self> {
        let mut parts = key.splitn(3, '@');
        let (version, blob, path) = (parts.next()?, parts.next()?, parts.next()?);
        (version == "1").then(|| Self {
            path: path.to_string(),
            blob_prefix: (blob != NO_BLOB).then(|| blob.to_string()),
        })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Visit {
    viewed_state: Option<String>,
}

impl AdoClient {
    /// The files the signed-in user marked as viewed. Reading counts as a visit
    /// to the pull request, as opening its page does.
    pub async fn list_pull_request_viewed_files(
        &self,
        repository_id: &str,
        pull_request_id: i64,
    ) -> Result<Vec<ViewedFile>> {
        let body = request(repository_id, pull_request_id, None);
        let visit = visit(self.post_json_read(PATH, QUERY, &body).await?)?;
        let Some(state) = visit.viewed_state else {
            return Ok(Vec::new());
        };
        let state: Value = serde_json::from_str(&state)?;
        let Some(marks) = state.get("hashes").and_then(Value::as_object) else {
            return Ok(Vec::new());
        };
        Ok(marks
            .iter()
            .filter(|(_, status)| status.as_i64() == Some(VIEWED))
            .filter_map(|(key, _)| ViewedFile::parse(key))
            .collect())
    }

    /// Adds or removes the signed-in user's marks; the other marks stay.
    pub async fn set_pull_request_files_viewed(
        &self,
        repository_id: &str,
        pull_request_id: i64,
        files: &[ViewedFile],
        viewed: bool,
    ) -> Result<()> {
        let (status, keys): (_, Vec<String>) = if viewed {
            (VIEWED, files.iter().map(ViewedFile::key).collect())
        } else {
            let keys = files.iter().flat_map(ViewedFile::keys_to_clear);
            (NOT_VIEWED, keys.collect())
        };
        for keys in keys.chunks(MAX_MARKS) {
            let body = request(repository_id, pull_request_id, Some((status, keys)));
            // Sending the same marks again changes nothing, so it may be retried.
            visit(self.post_json_read(PATH, QUERY, &body).await?)?;
        }
        Ok(())
    }
}

fn request(repository_id: &str, pull_request_id: i64, change: Option<(i64, &[String])>) -> Value {
    let mut properties = json!({ "repositoryId": repository_id, "pullRequestId": pull_request_id });
    if let Some((status, keys)) = change {
        properties["modifyViewedStatus"] = json!(status);
        properties["modifyHashes"] = json!(keys);
    }
    json!({
        "contributionIds": [PROVIDER],
        "dataProviderContext": { "properties": properties },
    })
}

/// The endpoint answers 200 when it did nothing too: with an exception, or with
/// no data for a pull request it does not find.
fn visit(response: Value) -> Result<Visit> {
    let found = response
        .pointer(&format!("/dataProviders/{PROVIDER}/visit"))
        .filter(|visit| visit.is_object());
    if let Some(found) = found {
        return Ok(serde_json::from_value(found.clone())?);
    }
    let message = response
        .pointer(&format!("/dataProviderExceptions/{PROVIDER}/message"))
        .and_then(Value::as_str)
        .unwrap_or("Azure DevOps returned no Viewed marks for this pull request");
    Err(AdoError::Api {
        status: 200,
        body: String::new(),
        message: Some(message.to_string()),
        type_key: None,
    })
}
