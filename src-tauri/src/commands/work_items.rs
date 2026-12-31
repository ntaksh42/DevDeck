use tauri::State;

use crate::app_state::{ensure_write_enabled, run_blocking, AppState};
use crate::error::Result;
use crate::work_items::{
    AddWorkItemCommentInput, AddWorkItemLinkInput, AssignWorkItemsInput, BulkWorkItemResult,
    CachedWorkItemQueryResult, CreateWorkItemBranchInput, CreateWorkItemInput,
    DeleteWorkItemCommentInput, FetchWorkItemImageInput, FollowWorkItemInput,
    GetLinkedPullRequestStatusInput, GetWorkItemPreviewInput, GetWorkItemSummariesInput,
    LinkedPullRequestStatus, ListFollowedWorkItemsInput, ListMyWorkItemsInput,
    ListWorkItemProjectsInput, ListWorkItemUpdatesInput, MentionCandidate,
    RecordAssigneeInteractionInput, RecordMentionInteractionInput, RemoveWorkItemLinkInput,
    ResolveMentionIdentitiesInput, RunWorkItemQueryInput, SearchWorkItemAssigneesInput,
    SearchWorkItemMentionsInput, SetWorkItemCommentReactionInput, SetWorkItemsPriorityInput,
    SetWorkItemsStateInput, SetWorkItemsTagsInput, UnfollowWorkItemInput,
    UpdateWorkItemCommentInput, UpdateWorkItemFieldsInput, WorkItemAssigneeCandidate,
    WorkItemBranchResult, WorkItemComment, WorkItemImage, WorkItemPreview, WorkItemProjectOption,
    WorkItemSummary, WorkItemUpdateSummary,
};

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_my_work_items(
    input: ListMyWorkItemsInput,
    state: State<'_, AppState>,
) -> Result<Vec<WorkItemSummary>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_my_work_items(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_work_item_projects(
    input: ListWorkItemProjectsInput,
    state: State<'_, AppState>,
) -> Result<Vec<WorkItemProjectOption>> {
    super::query_deadline::with_query_deadline(async {
        state
            .provider_for_organization(input.organization_id.as_deref())
            .await?
            .list_work_item_projects(input)
            .await
    })
    .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn run_work_item_query(
    input: RunWorkItemQueryInput,
    state: State<'_, AppState>,
) -> Result<Vec<WorkItemSummary>> {
    let provider = state
        .provider_for_organization(input.organization_id.as_deref())
        .await?;
    super::query_deadline::with_query_deadline(provider.run_work_item_query(input)).await
}

/// The rows `run_work_item_query` returned for this query last time, if any.
#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn get_cached_work_item_query(
    input: RunWorkItemQueryInput,
    state: State<'_, AppState>,
) -> Result<Option<CachedWorkItemQueryResult>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .get_cached_work_item_query(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn count_work_item_query(
    input: RunWorkItemQueryInput,
    state: State<'_, AppState>,
) -> Result<usize> {
    let provider = state
        .provider_for_organization(input.organization_id.as_deref())
        .await?;
    super::query_deadline::with_query_deadline(provider.count_work_item_query(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn get_work_item_preview_links(
    input: GetWorkItemPreviewInput,
    state: State<'_, AppState>,
) -> Result<crate::work_items::PreviewLinks> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .get_work_item_preview_links(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn get_work_item_preview(
    input: GetWorkItemPreviewInput,
    state: State<'_, AppState>,
) -> Result<WorkItemPreview> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .get_work_item_preview(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn get_linked_pull_request_status(
    input: GetLinkedPullRequestStatusInput,
    state: State<'_, AppState>,
) -> Result<Option<LinkedPullRequestStatus>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .get_linked_pull_request_status(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn search_work_item_mentions(
    input: SearchWorkItemMentionsInput,
    state: State<'_, AppState>,
) -> Result<Vec<MentionCandidate>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .search_work_item_mentions(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn resolve_mention_identities(
    input: ResolveMentionIdentitiesInput,
    state: State<'_, AppState>,
) -> Result<Vec<MentionCandidate>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .resolve_mention_identities(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn record_mention_interaction(
    input: RecordMentionInteractionInput,
    state: State<'_, AppState>,
) -> Result<()> {
    let service = state.work_items.clone();
    run_blocking(move || service.record_mention_interaction(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn record_assignee_interaction(
    input: RecordAssigneeInteractionInput,
    state: State<'_, AppState>,
) -> Result<()> {
    let service = state.work_items.clone();
    run_blocking(move || service.record_assignee_interaction(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn search_work_item_assignees(
    input: SearchWorkItemAssigneesInput,
    state: State<'_, AppState>,
) -> Result<Vec<WorkItemAssigneeCandidate>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .search_work_item_assignees(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn fetch_work_item_image(
    input: FetchWorkItemImageInput,
    state: State<'_, AppState>,
) -> Result<WorkItemImage> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .fetch_work_item_image(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn add_work_item_comment(
    input: AddWorkItemCommentInput,
    state: State<'_, AppState>,
) -> Result<WorkItemComment> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .add_work_item_comment(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn add_work_item_link(
    input: AddWorkItemLinkInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .add_work_item_link(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn remove_work_item_link(
    input: RemoveWorkItemLinkInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .remove_work_item_link(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn delete_work_item_comment(
    input: DeleteWorkItemCommentInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .delete_work_item_comment(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn update_work_item_comment(
    input: UpdateWorkItemCommentInput,
    state: State<'_, AppState>,
) -> Result<WorkItemComment> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .update_work_item_comment(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn set_work_item_comment_reaction(
    input: SetWorkItemCommentReactionInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .set_work_item_comment_reaction(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_work_item_updates(
    input: ListWorkItemUpdatesInput,
    state: State<'_, AppState>,
) -> Result<Vec<WorkItemUpdateSummary>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_work_item_updates(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn set_work_items_state(
    input: SetWorkItemsStateInput,
    state: State<'_, AppState>,
) -> Result<Vec<BulkWorkItemResult>> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .set_work_items_state(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn assign_work_items(
    input: AssignWorkItemsInput,
    state: State<'_, AppState>,
) -> Result<Vec<BulkWorkItemResult>> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .assign_work_items(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn set_work_items_priority(
    input: SetWorkItemsPriorityInput,
    state: State<'_, AppState>,
) -> Result<Vec<BulkWorkItemResult>> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .set_work_items_priority(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn set_work_items_tags(
    input: SetWorkItemsTagsInput,
    state: State<'_, AppState>,
) -> Result<Vec<BulkWorkItemResult>> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .set_work_items_tags(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn create_work_item(
    input: CreateWorkItemInput,
    state: State<'_, AppState>,
) -> Result<WorkItemSummary> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .create_work_item(input)
        .await
}

/// Creates a branch and links it to the work item.
#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn create_work_item_branch(
    input: CreateWorkItemBranchInput,
    state: State<'_, AppState>,
) -> Result<WorkItemBranchResult> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .create_work_item_branch(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn get_work_item_summaries(
    input: GetWorkItemSummariesInput,
    state: State<'_, AppState>,
) -> Result<Vec<WorkItemSummary>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .get_work_item_summaries(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn update_work_item_fields(
    input: UpdateWorkItemFieldsInput,
    state: State<'_, AppState>,
) -> Result<WorkItemPreview> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .update_work_item_fields(input)
        .await
}

// Local follow watchlist (issue #304): no Azure DevOps API involved, so these
// skip `ensure_write_enabled` the same way `snooze_item` does.
#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn follow_work_item(
    input: FollowWorkItemInput,
    state: State<'_, AppState>,
) -> Result<()> {
    let service = state.work_items.clone();
    run_blocking(move || service.follow_work_item(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn unfollow_work_item(
    input: UnfollowWorkItemInput,
    state: State<'_, AppState>,
) -> Result<()> {
    let service = state.work_items.clone();
    run_blocking(move || service.unfollow_work_item(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_followed_work_items(
    input: ListFollowedWorkItemsInput,
    state: State<'_, AppState>,
) -> Result<Vec<WorkItemSummary>> {
    let service = state.work_items.clone();
    run_blocking(move || service.list_followed_work_items(input)).await
}

#[cfg(test)]
mod tests {
    /// Items of another connection can be open (from the Inbox), so commands
    /// must not go to the active connection's provider.
    #[test]
    fn every_command_uses_the_provider_of_its_organization() {
        let active = concat!(".provider", "()");
        assert!(!include_str!("work_items.rs").contains(active));
    }
}
