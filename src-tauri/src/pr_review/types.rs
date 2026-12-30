use serde::{Deserialize, Serialize};

use crate::db::AppDatabase;
use crate::secrets::SecretStore;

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
pub struct ListPullRequestChangesSinceInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    /// Source branch tip the user last looked at.
    pub previous_commit_id: String,
}

/// A branch policy as evaluated for one pull request.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrPolicy {
    pub name: String,
    /// `approved` | `rejected` | `running` | `queued` | `broken`.
    pub status: String,
    pub is_blocking: bool,
    pub minimum_approver_count: Option<i64>,
    pub build_id: Option<i64>,
    pub build_definition_id: Option<i64>,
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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PostPullRequestCommentInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    /// None creates a new thread; Some replies to an existing thread.
    pub thread_id: Option<i64>,
    pub content: String,
    /// File + optional line range anchor for a new inline/file thread.
    /// `right_line` targets the new side, `left_line` the old side; omitting
    /// both with `file_path` creates a file-level thread.
    pub file_path: Option<String>,
    pub right_line: Option<i64>,
    pub right_line_end: Option<i64>,
    pub right_offset: Option<i64>,
    pub right_offset_end: Option<i64>,
    pub left_line: Option<i64>,
    pub left_line_end: Option<i64>,
    pub left_offset: Option<i64>,
    pub left_offset_end: Option<i64>,
    /// The version the line numbers belong to (see `PullRequestChanges`).
    pub iteration_id: Option<i64>,
    pub compare_to: Option<i64>,
    pub change_tracking_id: Option<i64>,
}

/// Replaces `start_line..=end_line` of the file at the source branch's tip.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyPullRequestSuggestionInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub file_path: String,
    pub start_line: usize,
    pub end_line: usize,
    /// What those lines read now, so a moved line is never overwritten.
    pub expected: String,
    /// `None` deletes the lines; an empty string leaves one blank line.
    pub replacement: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListFileCommitsInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub file_path: String,
    pub commit_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileCommit {
    pub commit_id: String,
    pub comment: String,
    pub author_name: Option<String>,
    pub author_date: Option<String>,
    pub pull_request_id: Option<i64>,
    pub pull_request_title: Option<String>,
    /// The pull request when known, else the commit.
    pub web_url: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetPullRequestThreadStatusInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub thread_id: i64,
    /// "active" | "fixed" | "wontFix" | "closed" | "byDesign" | "pending"
    pub status: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TogglePullRequestCommentLikeInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub thread_id: i64,
    pub comment_id: i64,
    pub liked: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListPullRequestChangesForRangeInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub iteration_id: Option<i64>,
    pub compare_to: Option<i64>,
    pub commit_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrIteration {
    pub id: i64,
    pub description: Option<String>,
    pub author: Option<String>,
    pub created_date: Option<String>,
    pub base_commit_id: Option<String>,
    pub target_commit_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrFileImages {
    pub file_path: String,
    pub base_data_url: Option<String>,
    pub target_data_url: Option<String>,
    pub base_unavailable_reason: Option<String>,
    pub target_unavailable_reason: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmitPullRequestVoteInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub vote: i32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePullRequestInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    /// "abandon" | "reactivate" | "publish" | "draft" | "complete"
    pub action: String,
    /// Required for "complete": noFastForward | squash | rebase | rebaseMerge
    pub merge_strategy: Option<String>,
    pub delete_source_branch: Option<bool>,
    /// When completing, transition linked work items to their next state.
    pub transition_work_items: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetPullRequestReviewerRequiredInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub reviewer_id: String,
    pub is_required: bool,
}

/// Adds a reviewer to a pull request. `reviewer_id` is the identity to add;
/// omit it to add the signed-in user ("Add me").
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddPullRequestReviewerInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub reviewer_id: Option<String>,
    #[serde(default)]
    pub is_required: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemovePullRequestReviewerInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub reviewer_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePullRequestDetailsInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub title: String,
    pub description: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrDetailsResult {
    pub title: String,
    pub description: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrStatusResult {
    pub status: Option<String>,
    pub is_draft: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPullRequestMentionsInput {
    pub organization_id: Option<String>,
    pub query: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditPullRequestCommentInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub thread_id: i64,
    pub comment_id: i64,
    pub content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeletePullRequestCommentInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub thread_id: i64,
    pub comment_id: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrCommit {
    pub commit_id: String,
    pub short_commit_id: String,
    pub comment: String,
    pub author_name: Option<String>,
    pub author_date: Option<String>,
    pub web_url: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestReview {
    pub pull_request_id: i64,
    /// Azure DevOps status; only read in Rust to drop closed PRs from the grids.
    #[serde(skip)]
    pub status: Option<String>,
    pub title: String,
    pub description: Option<String>,
    pub source_ref_name: String,
    pub target_ref_name: String,
    pub created_by: Option<String>,
    pub creation_date: Option<String>,
    pub is_draft: bool,
    pub auto_complete: bool,
    pub reviewers: Vec<PrReviewer>,
    /// Active labels (tags) on the pull request.
    pub labels: Vec<PrLabel>,
    pub threads: Vec<PrThread>,
    /// People on this pull request, offered first when mentioning someone.
    pub participants: Vec<crate::work_items::MentionCandidate>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrLabel {
    /// Label id, used to target removal.
    pub id: String,
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddPullRequestLabelInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub name: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemovePullRequestLabelInput {
    #[serde(flatten)]
    pub pr: PrLocator,
    pub label_id: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrReviewer {
    /// Azure DevOps identity id, used to target reviewer mutations.
    pub id: Option<String>,
    pub display_name: String,
    pub vote: i32,
    pub vote_label: String,
    pub is_required: bool,
    pub is_me: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrThread {
    pub id: i64,
    pub status: Option<String>,
    pub is_resolved: bool,
    pub file_path: Option<String>,
    pub right_line: Option<i64>,
    pub right_line_end: Option<i64>,
    pub right_offset: Option<i64>,
    pub right_offset_end: Option<i64>,
    pub left_line: Option<i64>,
    pub left_line_end: Option<i64>,
    pub left_offset: Option<i64>,
    pub left_offset_end: Option<i64>,
    /// Where the thread was written, when that is known.
    pub origin: Option<PrThreadOrigin>,
    pub comments: Vec<PrComment>,
}

/// The version and position a thread was written at, before later pushes moved it.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PrThreadOrigin {
    pub iteration_id: i64,
    pub file_path: Option<String>,
    pub right_line: Option<i64>,
    pub left_line: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrComment {
    pub id: i64,
    pub parent_comment_id: Option<i64>,
    pub content: Option<String>,
    pub author: Option<String>,
    pub published_date: Option<String>,
    pub is_system: bool,
    pub is_mine: bool,
    pub likes_count: usize,
    pub is_liked_by_me: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestChanges {
    pub base_commit_id: Option<String>,
    pub target_commit_id: Option<String>,
    /// The iteration shown and the one it is compared with (`0`: the base),
    /// when both sides are iterations.
    pub iteration_id: Option<i64>,
    pub compare_to: Option<i64>,
    pub files: Vec<PrChangedFile>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrChangedFile {
    pub path: String,
    pub change_type: String,
    pub original_path: Option<String>,
    /// Blob id of the content shown: unchanged content keeps its id across pushes.
    pub content_id: Option<String>,
    pub change_tracking_id: Option<i64>,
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

#[derive(Debug, Clone)]
pub struct PrReviewService {
    pub(super) db: AppDatabase,
    pub(super) secrets: SecretStore,
    pub(super) iterations: super::iterations::IterationRequests,
}

impl PrReviewService {
    pub fn new(db: AppDatabase, secrets: SecretStore) -> Self {
        Self {
            db,
            secrets,
            iterations: Default::default(),
        }
    }
}
