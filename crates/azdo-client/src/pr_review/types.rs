use chrono::{DateTime, Utc};
use serde::Deserialize;

use crate::git::{IdentityRef, IdentityRefWithVote};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitPullRequestDetail {
    pub pull_request_id: i64,
    pub title: String,
    pub description: Option<String>,
    pub source_ref_name: String,
    pub target_ref_name: String,
    pub created_by: Option<IdentityRef>,
    pub creation_date: Option<DateTime<Utc>>,
    pub reviewers: Option<Vec<IdentityRefWithVote>>,
    pub is_draft: Option<bool>,
    pub status: Option<String>,
    /// Set when auto-complete is enabled (the identity that turned it on).
    pub auto_complete_set_by: Option<IdentityRef>,
    /// Tip of the source branch; required when completing a PR to guard against
    /// merging a stale revision.
    pub last_merge_source_commit: Option<GitCommitRefId>,
    /// Set when the source branch lives in a fork.
    pub fork_source: Option<serde_json::Value>,
    /// Labels (tags) on the pull request, including deactivated ones.
    #[serde(default)]
    pub labels: Vec<PullRequestLabel>,
}

/// A pull request label (`WebApiTagDefinition`).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequestLabel {
    pub id: String,
    pub name: String,
    /// False for a label that was removed but still exists as a definition.
    #[serde(default = "label_active_default")]
    pub active: bool,
}

fn label_active_default() -> bool {
    true
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitThread {
    pub id: i64,
    pub status: Option<String>,
    #[serde(default)]
    pub is_deleted: bool,
    pub comments: Option<Vec<GitThreadComment>>,
    pub thread_context: Option<GitThreadContext>,
    pub pull_request_thread_context: Option<GitPullRequestThreadContext>,
}

/// Which version of the pull request a thread was written on.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitPullRequestThreadContext {
    pub iteration_context: Option<GitIterationContext>,
    /// Present when the thread was moved to a later iteration.
    pub tracking_criteria: Option<GitTrackingCriteria>,
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitIterationContext {
    /// Left side; equal to the second one when the left side is the PR's base.
    pub first_comparing_iteration: i64,
    pub second_comparing_iteration: i64,
}

/// Where a tracked thread was before Azure DevOps moved it.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitTrackingCriteria {
    pub orig_file_path: Option<String>,
    pub orig_right_file_start: Option<GitFilePosition>,
    pub orig_left_file_start: Option<GitFilePosition>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitThreadComment {
    pub id: i64,
    pub parent_comment_id: Option<i64>,
    pub content: Option<String>,
    pub comment_type: Option<String>,
    pub author: Option<IdentityRef>,
    pub published_date: Option<DateTime<Utc>>,
    #[serde(default)]
    pub is_deleted: bool,
    #[serde(default)]
    pub users_liked: Vec<IdentityRef>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitThreadContext {
    pub file_path: Option<String>,
    pub right_file_start: Option<GitFilePosition>,
    pub right_file_end: Option<GitFilePosition>,
    pub left_file_start: Option<GitFilePosition>,
    pub left_file_end: Option<GitFilePosition>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFilePosition {
    pub line: i64,
    pub offset: Option<i64>,
}

/// Anchor for a new file-scoped thread. Set `right_line` to anchor on the
/// target (new) side of the diff, `left_line` to anchor on the base (old) side,
/// or omit both to create a file-level comment. Optional 1-based column offsets
/// narrow the anchor to a character range within the line(s).
#[derive(Debug, Clone, Default)]
pub struct NewThreadContext {
    pub file_path: String,
    pub right_line: Option<i64>,
    pub right_line_end: Option<i64>,
    pub right_offset: Option<i64>,
    pub right_offset_end: Option<i64>,
    pub left_line: Option<i64>,
    pub left_line_end: Option<i64>,
    pub left_offset: Option<i64>,
    pub left_offset_end: Option<i64>,
    /// The compared versions the line numbers belong to.
    pub iteration: Option<NewThreadIteration>,
}

/// The versions a new thread's line numbers belong to, so Azure DevOps can
/// follow the line across pushes.
#[derive(Debug, Clone, Copy)]
pub struct NewThreadIteration {
    /// Iteration on the left side; `0` for the PR's base.
    pub compare_to: i64,
    pub iteration_id: i64,
    pub change_tracking_id: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitIteration {
    pub id: i64,
    pub description: Option<String>,
    pub author: Option<IdentityRef>,
    pub created_date: Option<DateTime<Utc>>,
    pub source_ref_commit: Option<GitCommitRefId>,
    pub common_ref_commit: Option<GitCommitRefId>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitRefId {
    pub commit_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitIterationChanges {
    #[serde(default)]
    pub change_entries: Vec<GitChangeEntry>,
    /// Continuation cursor when the change set spans multiple pages.
    pub next_skip: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitChangeEntry {
    pub change_type: Option<String>,
    pub item: Option<GitChangeItem>,
    /// Pre-rename path when the change is a rename (commit diff responses).
    pub source_server_item: Option<String>,
    /// Path before the change in pull request iteration changes: the old
    /// path of a rename, and the only path of a delete (whose `item.path`
    /// is empty there).
    pub original_path: Option<String>,
    /// Identifies the file across iterations (pull request changes only).
    pub change_tracking_id: Option<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitChangeItem {
    pub path: Option<String>,
    pub is_folder: Option<bool>,
    /// Blob id: equal ids mean equal content.
    pub object_id: Option<String>,
    pub original_object_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitItemContent {
    pub content: Option<String>,
    pub content_metadata: Option<GitContentMetadata>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitContentMetadata {
    pub is_binary: Option<bool>,
}

/// Minimal `ResourceRef` (`{ id, url }`) returned by the pull request
/// work-items endpoint; `id` is a string in the REST payload.
#[derive(Debug, Deserialize)]
pub struct ResourceRef {
    pub id: String,
}
