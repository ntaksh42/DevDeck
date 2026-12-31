//! Work item operations backed by Azure DevOps features GitHub issues lack
//! (WIQL, custom fields, area paths, links). They are refused by default, so a
//! provider implements only what its platform has.

use async_trait::async_trait;

use super::{azure_devops_only, AzdoProvider, GithubProvider};
use crate::app_state::run_blocking;
use crate::error::Result;
use crate::work_items::{
    AddWorkItemLinkInput, CachedWorkItemQueryResult, ClassificationNodesResult,
    CreateWorkItemBranchInput, CreateWorkItemInput, FetchWorkItemImageInput,
    GetLinkedPullRequestStatusInput, GetSavedQueryInput, GetWorkItemPreviewInput,
    GetWorkItemSummariesInput, LinkedPullRequestStatus, ListClassificationNodesInput,
    ListProjectQueriesInput, ListWorkItemFieldAllowedValuesInput, ListWorkItemFieldsInput,
    ListWorkItemTypeStatesInput, ListWorkItemTypesInput, MentionCandidate, PreviewLinks,
    ProjectQueryOption, RemoveWorkItemLinkInput, ResolveMentionIdentitiesInput,
    RunWorkItemQueryInput, SavedQueryResult, SetWorkItemCommentReactionInput,
    UpdateWorkItemFieldsInput, WorkItemBranchResult, WorkItemFieldOption, WorkItemImage,
    WorkItemPreview, WorkItemSummary,
};

#[async_trait]
pub(crate) trait WorkItemProvider: Send + Sync {
    async fn run_work_item_query(
        &self,
        _input: RunWorkItemQueryInput,
    ) -> Result<Vec<WorkItemSummary>> {
        azure_devops_only("work item queries are")
    }
    /// The rows `run_work_item_query` returned for this query last time, if any.
    async fn get_cached_work_item_query(
        &self,
        _input: RunWorkItemQueryInput,
    ) -> Result<Option<CachedWorkItemQueryResult>> {
        Ok(None)
    }
    async fn count_work_item_query(&self, _input: RunWorkItemQueryInput) -> Result<usize> {
        azure_devops_only("work item queries are")
    }
    async fn get_work_item_preview_links(
        &self,
        _input: GetWorkItemPreviewInput,
    ) -> Result<PreviewLinks> {
        azure_devops_only("work item links are")
    }
    async fn get_linked_pull_request_status(
        &self,
        _input: GetLinkedPullRequestStatusInput,
    ) -> Result<Option<LinkedPullRequestStatus>> {
        azure_devops_only("linked pull request status is")
    }
    async fn resolve_mention_identities(
        &self,
        _input: ResolveMentionIdentitiesInput,
    ) -> Result<Vec<MentionCandidate>> {
        azure_devops_only("mention lookup by ID is")
    }
    async fn fetch_work_item_image(
        &self,
        _input: FetchWorkItemImageInput,
    ) -> Result<WorkItemImage> {
        azure_devops_only("loading attached images is")
    }
    async fn add_work_item_link(&self, _input: AddWorkItemLinkInput) -> Result<()> {
        azure_devops_only("work item links are")
    }
    async fn remove_work_item_link(&self, _input: RemoveWorkItemLinkInput) -> Result<()> {
        azure_devops_only("work item links are")
    }
    async fn set_work_item_comment_reaction(
        &self,
        _input: SetWorkItemCommentReactionInput,
    ) -> Result<()> {
        azure_devops_only("comment reactions are")
    }
    async fn create_work_item(&self, _input: CreateWorkItemInput) -> Result<WorkItemSummary> {
        azure_devops_only("creating work items is")
    }
    async fn create_work_item_branch(
        &self,
        _input: CreateWorkItemBranchInput,
    ) -> Result<WorkItemBranchResult> {
        azure_devops_only("creating a branch from a work item is")
    }
    async fn get_work_item_summaries(
        &self,
        _input: GetWorkItemSummariesInput,
    ) -> Result<Vec<WorkItemSummary>> {
        azure_devops_only("looking up work items by ID is")
    }
    async fn list_work_item_types(&self, _input: ListWorkItemTypesInput) -> Result<Vec<String>> {
        azure_devops_only("work item types are")
    }
    async fn update_work_item_fields(
        &self,
        _input: UpdateWorkItemFieldsInput,
    ) -> Result<WorkItemPreview> {
        azure_devops_only("editing work item fields is")
    }
    async fn list_work_item_field_allowed_values(
        &self,
        _input: ListWorkItemFieldAllowedValuesInput,
    ) -> Result<Vec<String>> {
        azure_devops_only("work item fields are")
    }
    async fn list_work_item_type_states(
        &self,
        _input: ListWorkItemTypeStatesInput,
    ) -> Result<Vec<String>> {
        azure_devops_only("work item states are")
    }
    async fn list_work_item_fields(
        &self,
        _input: ListWorkItemFieldsInput,
    ) -> Result<Vec<WorkItemFieldOption>> {
        azure_devops_only("work item fields are")
    }
    async fn list_classification_nodes(
        &self,
        _input: ListClassificationNodesInput,
    ) -> Result<ClassificationNodesResult> {
        azure_devops_only("area and iteration paths are")
    }
    async fn get_saved_query(&self, _input: GetSavedQueryInput) -> Result<SavedQueryResult> {
        azure_devops_only("saved queries are")
    }
    async fn list_project_queries(
        &self,
        _input: ListProjectQueriesInput,
    ) -> Result<Vec<ProjectQueryOption>> {
        azure_devops_only("saved queries are")
    }
}

impl WorkItemProvider for GithubProvider {}

#[async_trait]
impl WorkItemProvider for AzdoProvider {
    async fn run_work_item_query(
        &self,
        input: RunWorkItemQueryInput,
    ) -> Result<Vec<WorkItemSummary>> {
        self.work_items.run_query(input).await
    }
    async fn get_cached_work_item_query(
        &self,
        input: RunWorkItemQueryInput,
    ) -> Result<Option<CachedWorkItemQueryResult>> {
        let service = self.work_items.clone();
        run_blocking(move || service.cached_query(input)).await
    }
    async fn count_work_item_query(&self, input: RunWorkItemQueryInput) -> Result<usize> {
        self.work_items.count_query(input).await
    }
    async fn get_work_item_preview_links(
        &self,
        input: GetWorkItemPreviewInput,
    ) -> Result<PreviewLinks> {
        self.work_items.preview_links(input).await
    }
    async fn get_linked_pull_request_status(
        &self,
        input: GetLinkedPullRequestStatusInput,
    ) -> Result<Option<LinkedPullRequestStatus>> {
        self.work_items.linked_pull_request_status(input).await
    }
    async fn resolve_mention_identities(
        &self,
        input: ResolveMentionIdentitiesInput,
    ) -> Result<Vec<MentionCandidate>> {
        self.work_items.resolve_mention_identities(input).await
    }
    async fn fetch_work_item_image(&self, input: FetchWorkItemImageInput) -> Result<WorkItemImage> {
        self.work_items.fetch_image(input).await
    }
    async fn add_work_item_link(&self, input: AddWorkItemLinkInput) -> Result<()> {
        self.work_items.add_link(input).await
    }
    async fn remove_work_item_link(&self, input: RemoveWorkItemLinkInput) -> Result<()> {
        self.work_items.remove_link(input).await
    }
    async fn set_work_item_comment_reaction(
        &self,
        input: SetWorkItemCommentReactionInput,
    ) -> Result<()> {
        self.work_items.set_comment_reaction(input).await
    }
    async fn create_work_item(&self, input: CreateWorkItemInput) -> Result<WorkItemSummary> {
        self.work_items.create_item(input).await
    }
    async fn create_work_item_branch(
        &self,
        input: CreateWorkItemBranchInput,
    ) -> Result<WorkItemBranchResult> {
        self.work_items.create_branch(input).await
    }
    async fn get_work_item_summaries(
        &self,
        input: GetWorkItemSummariesInput,
    ) -> Result<Vec<WorkItemSummary>> {
        self.work_items.summaries(input).await
    }
    async fn list_work_item_types(&self, input: ListWorkItemTypesInput) -> Result<Vec<String>> {
        self.work_items.list_types(input).await
    }
    async fn update_work_item_fields(
        &self,
        input: UpdateWorkItemFieldsInput,
    ) -> Result<WorkItemPreview> {
        self.work_items.update_fields(input).await
    }
    async fn list_work_item_field_allowed_values(
        &self,
        input: ListWorkItemFieldAllowedValuesInput,
    ) -> Result<Vec<String>> {
        self.work_items.list_field_allowed_values(input).await
    }
    async fn list_work_item_type_states(
        &self,
        input: ListWorkItemTypeStatesInput,
    ) -> Result<Vec<String>> {
        self.work_items.list_type_states(input).await
    }
    async fn list_work_item_fields(
        &self,
        input: ListWorkItemFieldsInput,
    ) -> Result<Vec<WorkItemFieldOption>> {
        self.work_items.list_fields(input).await
    }
    async fn list_classification_nodes(
        &self,
        input: ListClassificationNodesInput,
    ) -> Result<ClassificationNodesResult> {
        self.work_items.list_classification_nodes(input).await
    }
    async fn get_saved_query(&self, input: GetSavedQueryInput) -> Result<SavedQueryResult> {
        self.work_items.get_saved_query(input).await
    }
    async fn list_project_queries(
        &self,
        input: ListProjectQueriesInput,
    ) -> Result<Vec<ProjectQueryOption>> {
        self.work_items.list_project_queries(input).await
    }
}
