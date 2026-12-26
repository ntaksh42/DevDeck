use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListMyReviewPullRequestsInput {
    pub organization_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewPullRequestSummary {
    pub organization_id: String,
    pub project_id: String,
    pub project_name: String,
    pub repository_id: String,
    pub repository_name: String,
    pub pull_request_id: i64,
    pub title: String,
    pub created_by: Option<String>,
    pub creation_date: String,
    pub target_ref_name: String,
    pub web_url: Option<String>,
    pub my_vote: i32,
    pub my_vote_label: String,
    pub my_is_required: bool,
    pub is_draft: bool,
    pub merge_status: Option<String>,
    pub ci_status: Option<String>,
    pub ci_context: Option<String>,
    pub ci_check_count: i64,
    /// Tip of the source branch; a change means the author pushed.
    pub source_commit_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListMyCreatedPullRequestsInput {
    pub organization_id: Option<String>,
}

// Summary for PRs the authenticated user authored. Unlike a review summary the
// user's own vote is meaningless here, so it carries an approvals aggregate
// (how many reviewers approved) instead of a personal vote.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MyCreatedPullRequestSummary {
    pub organization_id: String,
    pub project_id: String,
    pub project_name: String,
    pub repository_id: String,
    pub repository_name: String,
    pub pull_request_id: i64,
    pub title: String,
    pub creation_date: String,
    pub source_ref_name: String,
    pub target_ref_name: String,
    pub web_url: Option<String>,
    pub is_draft: bool,
    pub approvals: i64,
    pub reviewer_count: i64,
    pub ready_to_merge: bool,
    pub merge_status: Option<String>,
    pub ci_status: Option<String>,
    pub ci_context: Option<String>,
    pub ci_check_count: i64,
}

#[derive(Debug, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MyCreatedPullRequestsResult {
    pub pull_requests: Vec<MyCreatedPullRequestSummary>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestSummary {
    pub organization_id: String,
    pub project_id: String,
    pub project_name: String,
    pub repository_id: String,
    pub repository_name: String,
    pub pull_request_id: i64,
    pub title: String,
    pub status: String,
    pub created_by: Option<String>,
    pub creation_date: String,
    pub closed_date: Option<String>,
    pub source_ref_name: String,
    pub target_ref_name: String,
    pub web_url: Option<String>,
    pub is_draft: bool,
}
