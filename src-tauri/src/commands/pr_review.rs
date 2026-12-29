use tauri::{AppHandle, Emitter, State};

use crate::app_state::{ensure_write_enabled, AppState};
use crate::error::Result;
use crate::pr_review::{
    AddPullRequestLabelInput, AddPullRequestReviewerInput, DeletePullRequestCommentInput,
    EditPullRequestCommentInput, GetPullRequestFileDiffInput, ListPullRequestChangesForRangeInput,
    PostPullRequestCommentInput, PrCommit, PrDetailsResult, PrFileImages, PrIteration, PrLabel,
    PrLocator, PrReviewer, PrStatusResult, PrThread, PullRequestChanges, PullRequestReview,
    RemovePullRequestLabelInput, RemovePullRequestReviewerInput, SearchPullRequestMentionsInput,
    SetPullRequestReviewerRequiredInput, SetPullRequestThreadStatusInput,
    SubmitPullRequestVoteInput, TogglePullRequestCommentLikeInput, UpdatePullRequestDetailsInput,
    UpdatePullRequestInput,
};
use crate::sync::{SyncScope, SyncUpdatedEvent};
use crate::work_items::MentionCandidate;

#[tauri::command]
pub(crate) async fn list_pr_dependency_paths(
    input: PrLocator,
    commit: String,
    state: State<'_, AppState>,
) -> Result<Vec<String>> {
    state.pr_review.dependency_paths(input, commit).await
}

#[tauri::command]
pub(crate) async fn search_pr_caller_files(
    input: PrLocator,
    symbol: String,
    definition: bool,
    state: State<'_, AppState>,
) -> Result<crate::pr_review::callers::CallerFiles> {
    state
        .pr_review
        .caller_files(input, symbol, definition)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub(crate) async fn list_file_commits(
    input: crate::pr_review::ListFileCommitsInput,
    state: State<'_, AppState>,
) -> Result<Vec<crate::pr_review::FileCommit>> {
    state.pr_review.list_file_commits(input).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub(crate) async fn list_pull_request_viewed_files(
    input: PrLocator,
    state: State<'_, AppState>,
) -> Result<Vec<crate::pr_review::PrViewedFile>> {
    state.pr_review.list_viewed_files(input).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub(crate) async fn set_pull_request_files_viewed(
    input: crate::pr_review::SetPullRequestFilesViewedInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    state.pr_review.set_files_viewed(input).await
}

/// Commits a comment's suggestion to the source branch; returns the commit id.
#[tauri::command]
pub(crate) async fn apply_pull_request_suggestion(
    input: crate::pr_review::ApplyPullRequestSuggestionInput,
    state: State<'_, AppState>,
) -> Result<String> {
    ensure_write_enabled(&state).await?;
    state.pr_review.apply_suggestion(input).await
}

#[tauri::command]
pub(crate) async fn upload_comment_image(
    input: crate::pr_review::CommentImageInput,
    state: State<'_, AppState>,
) -> Result<String> {
    ensure_write_enabled(&state).await?;
    state.pr_review.upload_comment_image(input).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn get_pull_request_review(
    input: PrLocator,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<PullRequestReview> {
    let locator = input.clone();
    let review = state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .get_pull_request_review(input)
        .await?;
    // Someone may have abandoned or completed it since the last sync.
    if let Some(status) = review.status.as_deref().filter(|s| *s != "active") {
        if let Some(org_id) = forget_closed_pull_request(&state, &locator, status).await {
            let event = SyncUpdatedEvent {
                org_id,
                scopes: vec![SyncScope::MyReviews],
            };
            if let Err(error) = app.emit("sync:updated", event) {
                tracing::warn!(%error, "failed to emit sync:updated");
            }
        }
    }
    Ok(review)
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_pull_request_changes(
    input: PrLocator,
    state: State<'_, AppState>,
) -> Result<PullRequestChanges> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_pull_request_changes(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_pull_request_changes_since(
    input: crate::pr_review::ListPullRequestChangesSinceInput,
    state: State<'_, AppState>,
) -> Result<PullRequestChanges> {
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .list_pull_request_changes_since(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_pull_request_iterations(
    input: PrLocator,
    state: State<'_, AppState>,
) -> Result<Vec<PrIteration>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_pull_request_iterations(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_pull_request_changes_for_range(
    input: ListPullRequestChangesForRangeInput,
    state: State<'_, AppState>,
) -> Result<PullRequestChanges> {
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .list_pull_request_changes_for_range(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn get_pull_request_file_images(
    input: GetPullRequestFileDiffInput,
    state: State<'_, AppState>,
) -> Result<PrFileImages> {
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .get_pull_request_file_images(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn toggle_pull_request_comment_like(
    input: TogglePullRequestCommentLikeInput,
    state: State<'_, AppState>,
) -> Result<PrThread> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .toggle_pull_request_comment_like(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_pull_request_policies(
    input: PrLocator,
    state: State<'_, AppState>,
) -> Result<Vec<crate::pr_review::PrPolicy>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_pull_request_policies(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_pull_request_commits(
    input: PrLocator,
    state: State<'_, AppState>,
) -> Result<Vec<PrCommit>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_pull_request_commits(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_pull_request_work_items(
    input: PrLocator,
    state: State<'_, AppState>,
) -> Result<Vec<i64>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_pull_request_work_items(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn post_pull_request_comment(
    input: PostPullRequestCommentInput,
    state: State<'_, AppState>,
) -> Result<PrThread> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .post_pull_request_comment(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn set_pull_request_thread_status(
    input: SetPullRequestThreadStatusInput,
    state: State<'_, AppState>,
) -> Result<PrThread> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .set_pull_request_thread_status(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn submit_pull_request_vote(
    input: SubmitPullRequestVoteInput,
    state: State<'_, AppState>,
) -> Result<PrReviewer> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .submit_pull_request_vote(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn update_pull_request(
    input: UpdatePullRequestInput,
    state: State<'_, AppState>,
) -> Result<PrStatusResult> {
    ensure_write_enabled(&state).await?;
    let locator = input.pr.clone();
    let result = state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .update_pull_request(input)
        .await?;
    if let Some(status) = result.status.as_deref().filter(|s| *s != "active") {
        forget_closed_pull_request(&state, &locator, status).await;
    } else if result.status.is_some() {
        // Reactivated: the next sync must list it again right away.
        let db = state.db.clone();
        let _ = tokio::task::spawn_blocking(move || {
            if let Ok(org) = db.resolve_organization(locator.organization_id.as_deref()) {
                db.forget_local_close(&org.id, &locator.repository_id, locator.pull_request_id);
            }
        })
        .await;
    }
    Ok(result)
}

/// The grids read the synced cache, which still lists a PR this app just
/// completed or abandoned; drop it now instead of waiting for the next sync.
/// Best-effort: the next sync removes it anyway. Returns the organization id
/// when a grid was still listing the PR.
async fn forget_closed_pull_request(
    state: &AppState,
    pr: &PrLocator,
    status: &str,
) -> Option<String> {
    let db = state.db.clone();
    let (pr, status) = (pr.clone(), status.to_string());
    let shared_cache_path = crate::shared_cache::path();
    let outcome = tokio::task::spawn_blocking(move || -> Result<Option<String>> {
        let org = db.resolve_organization(pr.organization_id.as_deref())?;
        let listed =
            db.forget_if_closed(&org.id, &pr.repository_id, pr.pull_request_id, &status)?;
        // The rows are already gone, so a shared cache failure must not stop
        // the grids from being told.
        let shared = crate::shared_cache::open_at(shared_cache_path).and_then(|conn| {
            crate::shared_cache::set_pull_request_status(
                &conn,
                &org.name,
                &pr.repository_id,
                pr.pull_request_id,
                &status,
            )
        });
        if let Err(error) = shared {
            tracing::warn!(%error, "failed to mark a closed pull request in the shared cache");
        }
        Ok(listed.then_some(org.id))
    })
    .await;
    match outcome {
        Ok(Ok(org_id)) => org_id,
        Ok(Err(error)) => {
            tracing::warn!(%error, "failed to drop a closed pull request from the cache");
            None
        }
        Err(_) => None,
    }
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn set_pull_request_reviewer_required(
    input: SetPullRequestReviewerRequiredInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .set_pull_request_reviewer_required(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn add_pull_request_label(
    input: AddPullRequestLabelInput,
    state: State<'_, AppState>,
) -> Result<PrLabel> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .add_pull_request_label(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn remove_pull_request_label(
    input: RemovePullRequestLabelInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .remove_pull_request_label(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn add_pull_request_reviewer(
    input: AddPullRequestReviewerInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .add_pull_request_reviewer(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn remove_pull_request_reviewer(
    input: RemovePullRequestReviewerInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .remove_pull_request_reviewer(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn update_pull_request_details(
    input: UpdatePullRequestDetailsInput,
    state: State<'_, AppState>,
) -> Result<PrDetailsResult> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .update_pull_request_details(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn search_pull_request_mentions(
    input: SearchPullRequestMentionsInput,
    state: State<'_, AppState>,
) -> Result<Vec<MentionCandidate>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .search_pull_request_mentions(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn edit_pull_request_comment(
    input: EditPullRequestCommentInput,
    state: State<'_, AppState>,
) -> Result<PrThread> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .edit_pull_request_comment(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn delete_pull_request_comment(
    input: DeletePullRequestCommentInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .delete_pull_request_comment(input)
        .await
}

#[cfg(test)]
mod tests {
    /// Items of another connection can be open (from the Inbox), so commands
    /// must not go to the active connection's provider.
    #[test]
    fn every_command_uses_the_provider_of_its_organization() {
        let active = concat!(".provider", "()");
        assert!(!include_str!("pr_review.rs").contains(active));
    }
}
