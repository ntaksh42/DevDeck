//! Provider abstraction. A single active connection (chosen in Settings)
//! determines one `Provider` that the command layer talks to, so the UI never
//! has to know whether it is talking to Azure DevOps or GitHub. The concrete
//! provider is swapped when the active connection changes.
//!
//! Operations that only one platform supports are still declared here; the
//! provider that lacks them returns `AppError::NotSupported`, and the
//! `capabilities()` map lets the UI hide the corresponding affordances up front
//! so a `NotSupported` error is never actually hit during normal use.

mod azdo;
mod github;
mod pull_request_code;
#[cfg(test)]
mod tests;
mod work_items;

pub(crate) use azdo::AzdoProvider;
pub(crate) use github::GithubProvider;
pub(crate) use pull_request_code::PullRequestCodeProvider;
pub(crate) use work_items::WorkItemProvider;

use async_trait::async_trait;
use serde::Serialize;

use crate::error::{AppError, Result};
use crate::pipelines::{
    CancelPipelineRunInput, FlakyTestReport, GetPipelineDefinitionInput, GetPipelineRunInput,
    GetPipelineRunLogTailInput, ListFlakyTestsInput, ListPipelineApprovalsInput,
    ListPipelineArtifactsInput, ListPipelineDefinitionsInput, ListPipelineProjectsInput,
    ListPipelineRunsInput, ListPipelineTestResultsInput, PipelineApprovalSummary, PipelineArtifact,
    PipelineDefinitionDetail, PipelineDefinitionOption, PipelineLogTail, PipelineProjectOption,
    PipelineRunDetail, PipelineRunProgress, PipelineRunSummary, PipelineTestResults,
    QueuePipelineRunInput, RerunPipelineRunInput, RetryPipelineStageInput,
    UpdatePipelineApprovalInput, UpdatePipelineDefinitionInput,
};
use crate::pr_review::{
    AddPullRequestLabelInput, AddPullRequestReviewerInput, DeletePullRequestCommentInput,
    EditPullRequestCommentInput, GetPullRequestFileDiffInput, ListPullRequestChangesForRangeInput,
    ListPullRequestChangesSinceInput, PostPullRequestCommentInput, PrCommit, PrDetailsResult,
    PrFileDiff, PrFileImages, PrIteration, PrLabel, PrLocator, PrPolicy, PrReviewer,
    PrStatusResult, PrThread, PullRequestChanges, PullRequestReview, RemovePullRequestLabelInput,
    RemovePullRequestReviewerInput, SearchPullRequestMentionsInput,
    SetPullRequestReviewerRequiredInput, SetPullRequestThreadStatusInput,
    SubmitPullRequestVoteInput, TogglePullRequestCommentLikeInput, UpdatePullRequestDetailsInput,
    UpdatePullRequestInput,
};
use crate::project_info::{ProjectInfoInput, ProjectTeams, ServiceConnectionInfo, ServiceHookInfo};
use crate::prs::{
    ListMyCreatedPullRequestsInput, ListMyReviewPullRequestsInput, MyCreatedPullRequestsResult,
    ReviewPullRequestSummary,
};
use crate::repos::{ListBranchesInput, ListRepositoriesInput, RepoBranch, RepositoryOption};
use crate::wiki::{GetWikiPageInput, SearchWikiInput, WikiPageContent, WikiSearchResults};
use crate::work_items::{
    AddWorkItemCommentInput, AssignWorkItemsInput, BulkWorkItemResult, DeleteWorkItemCommentInput,
    GetWorkItemPreviewInput, ListMyWorkItemsInput, ListWorkItemProjectsInput,
    ListWorkItemUpdatesInput, MentionCandidate, SearchWorkItemAssigneesInput,
    SearchWorkItemMentionsInput, SetWorkItemsPriorityInput, SetWorkItemsStateInput,
    SetWorkItemsTagsInput, UpdateWorkItemCommentInput, WorkItemAssigneeCandidate, WorkItemComment,
    WorkItemPreview, WorkItemProjectOption, WorkItemSummary, WorkItemUpdateSummary,
};

/// Which optional features the active provider supports. Serialized to the
/// frontend so provider-specific UI (e.g. Pipelines, work-item priority) can be
/// hidden when the active connection cannot serve it.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderCapabilities {
    /// Stable identifier of the platform: "azdo" | "github".
    #[serde(skip)]
    pub kind: &'static str,
    pub pull_requests: bool,
    pub pull_request_review: bool,
    pub work_items: bool,
    /// Saved WIQL queries, shown as Work Item Views (Azure DevOps only).
    pub work_item_queries: bool,
    pub pipelines: bool,
    /// Work-item priority field (Azure DevOps only).
    pub work_item_priority: bool,
    /// Resolving inline review threads (GitHub: via GraphQL; Azure DevOps: yes).
    pub resolve_review_threads: bool,
}

/// The platform name exposed to the frontend, derived from `kind`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderInfo {
    pub kind: String,
    pub capabilities: ProviderCapabilities,
}

/// The answer of an operation the active platform does not have.
fn azure_devops_only<T>(feature: &str) -> Result<T> {
    Err(AppError::NotSupported(format!(
        "{feature} only available for Azure DevOps connections"
    )))
}

/// Domain operations the command layer invokes, independent of platform.
// async_trait adds #[must_use] to methods already returning a must-use Future.
#[allow(clippy::double_must_use)]
#[async_trait]
pub(crate) trait Provider: WorkItemProvider + PullRequestCodeProvider {
    fn capabilities(&self) -> ProviderCapabilities;

    async fn list_my_created_pull_requests(
        &self,
        input: ListMyCreatedPullRequestsInput,
    ) -> Result<MyCreatedPullRequestsResult>;
    async fn list_my_review_pull_requests(
        &self,
        input: ListMyReviewPullRequestsInput,
    ) -> Result<Vec<ReviewPullRequestSummary>>;

    async fn list_my_work_items(&self, input: ListMyWorkItemsInput)
        -> Result<Vec<WorkItemSummary>>;
    async fn list_work_item_projects(
        &self,
        input: ListWorkItemProjectsInput,
    ) -> Result<Vec<WorkItemProjectOption>>;
    async fn get_work_item_preview(
        &self,
        input: GetWorkItemPreviewInput,
    ) -> Result<WorkItemPreview>;
    async fn list_work_item_updates(
        &self,
        input: ListWorkItemUpdatesInput,
    ) -> Result<Vec<WorkItemUpdateSummary>>;
    async fn add_work_item_comment(
        &self,
        input: AddWorkItemCommentInput,
    ) -> Result<WorkItemComment>;
    async fn update_work_item_comment(
        &self,
        input: UpdateWorkItemCommentInput,
    ) -> Result<WorkItemComment>;
    async fn delete_work_item_comment(&self, input: DeleteWorkItemCommentInput) -> Result<()>;
    async fn set_work_items_state(
        &self,
        input: SetWorkItemsStateInput,
    ) -> Result<Vec<BulkWorkItemResult>>;
    async fn assign_work_items(
        &self,
        input: AssignWorkItemsInput,
    ) -> Result<Vec<BulkWorkItemResult>>;
    async fn set_work_items_tags(
        &self,
        input: SetWorkItemsTagsInput,
    ) -> Result<Vec<BulkWorkItemResult>>;
    async fn set_work_items_priority(
        &self,
        input: SetWorkItemsPriorityInput,
    ) -> Result<Vec<BulkWorkItemResult>>;
    async fn search_work_item_mentions(
        &self,
        input: SearchWorkItemMentionsInput,
    ) -> Result<Vec<MentionCandidate>>;
    async fn search_work_item_assignees(
        &self,
        input: SearchWorkItemAssigneesInput,
    ) -> Result<Vec<WorkItemAssigneeCandidate>>;

    // --- Pull request review ---
    async fn get_pull_request_review(&self, input: PrLocator) -> Result<PullRequestReview>;
    async fn list_pull_request_changes(&self, input: PrLocator) -> Result<PullRequestChanges>;
    async fn get_pull_request_file_diff(
        &self,
        input: GetPullRequestFileDiffInput,
    ) -> Result<PrFileDiff>;
    async fn list_pull_request_commits(&self, input: PrLocator) -> Result<Vec<PrCommit>>;
    /// Files that differ from the source commit the user last looked at.
    async fn list_pull_request_changes_since(
        &self,
        _input: ListPullRequestChangesSinceInput,
    ) -> Result<PullRequestChanges> {
        Err(AppError::NotSupported(
            "changes since the last view are only available for Azure DevOps".to_string(),
        ))
    }
    async fn list_pull_request_iterations(&self, _input: PrLocator) -> Result<Vec<PrIteration>> {
        Err(AppError::NotSupported(
            "iterations are only available for Azure DevOps".to_string(),
        ))
    }
    async fn list_pull_request_changes_for_range(
        &self,
        _input: ListPullRequestChangesForRangeInput,
    ) -> Result<PullRequestChanges> {
        Err(AppError::NotSupported(
            "iteration and commit comparison is only available for Azure DevOps".to_string(),
        ))
    }
    async fn get_pull_request_file_images(
        &self,
        _input: GetPullRequestFileDiffInput,
    ) -> Result<PrFileImages> {
        Err(AppError::NotSupported(
            "image diff preview is only available for Azure DevOps".to_string(),
        ))
    }
    async fn toggle_pull_request_comment_like(
        &self,
        _input: TogglePullRequestCommentLikeInput,
    ) -> Result<PrThread> {
        Err(AppError::NotSupported(
            "comment likes are only available for Azure DevOps".to_string(),
        ))
    }
    /// Branch policies evaluated for the pull request.
    async fn list_pull_request_policies(&self, _input: PrLocator) -> Result<Vec<PrPolicy>> {
        Err(AppError::NotSupported(
            "merge requirements are only available for Azure DevOps".to_string(),
        ))
    }
    /// Ids of work items linked to the pull request.
    async fn list_pull_request_work_items(&self, input: PrLocator) -> Result<Vec<i64>>;
    async fn post_pull_request_comment(
        &self,
        input: PostPullRequestCommentInput,
    ) -> Result<PrThread>;
    async fn set_pull_request_thread_status(
        &self,
        input: SetPullRequestThreadStatusInput,
    ) -> Result<PrThread>;
    async fn submit_pull_request_vote(
        &self,
        input: SubmitPullRequestVoteInput,
    ) -> Result<PrReviewer>;
    async fn update_pull_request(&self, input: UpdatePullRequestInput) -> Result<PrStatusResult>;
    async fn set_pull_request_reviewer_required(
        &self,
        input: SetPullRequestReviewerRequiredInput,
    ) -> Result<()>;
    async fn add_pull_request_label(&self, input: AddPullRequestLabelInput) -> Result<PrLabel>;
    async fn remove_pull_request_label(&self, input: RemovePullRequestLabelInput) -> Result<()>;
    async fn add_pull_request_reviewer(&self, input: AddPullRequestReviewerInput) -> Result<()>;
    async fn remove_pull_request_reviewer(
        &self,
        input: RemovePullRequestReviewerInput,
    ) -> Result<()>;
    async fn update_pull_request_details(
        &self,
        input: UpdatePullRequestDetailsInput,
    ) -> Result<PrDetailsResult>;
    async fn search_pull_request_mentions(
        &self,
        input: SearchPullRequestMentionsInput,
    ) -> Result<Vec<MentionCandidate>>;
    async fn edit_pull_request_comment(
        &self,
        input: EditPullRequestCommentInput,
    ) -> Result<PrThread>;
    async fn delete_pull_request_comment(&self, input: DeletePullRequestCommentInput)
        -> Result<()>;

    // --- Project info, wiki & repositories ---
    async fn list_project_teams(&self, input: ProjectInfoInput) -> Result<ProjectTeams>;
    async fn list_service_connections(
        &self,
        input: ProjectInfoInput,
    ) -> Result<Vec<ServiceConnectionInfo>>;
    async fn list_service_hooks(&self, input: ProjectInfoInput) -> Result<Vec<ServiceHookInfo>>;
    async fn search_wiki(&self, input: SearchWikiInput) -> Result<WikiSearchResults>;
    async fn get_wiki_page(&self, input: GetWikiPageInput) -> Result<WikiPageContent>;
    async fn list_repositories(
        &self,
        input: ListRepositoriesInput,
    ) -> Result<Vec<RepositoryOption>>;
    async fn list_repo_branches(&self, input: ListBranchesInput) -> Result<Vec<RepoBranch>>;
    // --- Pipelines (GitHub: not supported) ---
    async fn list_pipeline_projects(
        &self,
        input: ListPipelineProjectsInput,
    ) -> Result<Vec<PipelineProjectOption>>;
    async fn list_pipeline_runs(
        &self,
        input: ListPipelineRunsInput,
    ) -> Result<Vec<PipelineRunSummary>>;
    async fn list_pipeline_definitions(
        &self,
        input: ListPipelineDefinitionsInput,
    ) -> Result<Vec<PipelineDefinitionOption>>;
    async fn get_pipeline_run(&self, input: GetPipelineRunInput) -> Result<PipelineRunDetail>;
    async fn get_pipeline_run_progress(
        &self,
        input: GetPipelineRunInput,
    ) -> Result<Option<PipelineRunProgress>>;
    async fn list_pipeline_artifacts(
        &self,
        input: ListPipelineArtifactsInput,
    ) -> Result<Vec<PipelineArtifact>>;
    async fn list_pipeline_test_results(
        &self,
        input: ListPipelineTestResultsInput,
    ) -> Result<PipelineTestResults>;
    async fn list_flaky_tests(&self, input: ListFlakyTestsInput) -> Result<FlakyTestReport>;
    async fn get_pipeline_definition(
        &self,
        input: GetPipelineDefinitionInput,
    ) -> Result<PipelineDefinitionDetail>;
    async fn update_pipeline_definition(
        &self,
        input: UpdatePipelineDefinitionInput,
    ) -> Result<PipelineDefinitionDetail>;
    async fn get_pipeline_run_log_tail(
        &self,
        input: GetPipelineRunLogTailInput,
    ) -> Result<PipelineLogTail>;
    async fn rerun_pipeline_run(&self, input: RerunPipelineRunInput) -> Result<PipelineRunSummary>;
    async fn queue_pipeline_run(&self, input: QueuePipelineRunInput) -> Result<PipelineRunSummary>;
    async fn retry_pipeline_stage(&self, input: RetryPipelineStageInput) -> Result<()>;
    async fn cancel_pipeline_run(
        &self,
        input: CancelPipelineRunInput,
    ) -> Result<PipelineRunSummary>;
    async fn list_pipeline_approvals(
        &self,
        input: ListPipelineApprovalsInput,
    ) -> Result<Vec<PipelineApprovalSummary>>;
    async fn update_pipeline_approval(
        &self,
        input: UpdatePipelineApprovalInput,
    ) -> Result<Vec<PipelineApprovalSummary>>;

    // --- Cross-kind command palette search ---
    async fn search_all(
        &self,
        input: crate::search::SearchAllInput,
    ) -> Result<crate::search::SearchAllResult>;
    async fn search_code(
        &self,
        input: crate::search_code::SearchCodeInput,
    ) -> Result<crate::search_code::CodeSearchResults>;
}
