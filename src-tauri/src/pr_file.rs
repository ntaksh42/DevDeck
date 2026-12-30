//! Types that name a pull request and one of its changed files. Both the diff
//! cache in `db` and `pr_review` use them, so they belong to neither.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrLocator {
    pub organization_id: Option<String>,
    pub project_id: String,
    pub repository_id: String,
    pub pull_request_id: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetPullRequestFileDiffInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub file_path: String,
    pub original_path: Option<String>,
    pub change_type: String,
    pub base_commit_id: Option<String>,
    pub target_commit_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrFileDiff {
    pub file_path: String,
    pub base_content: Option<String>,
    pub target_content: Option<String>,
    pub base_unavailable_reason: Option<String>,
    pub target_unavailable_reason: Option<String>,
}
