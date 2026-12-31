//! Reading the code around a pull request: dependencies, callers and line history.

use tauri::State;

use crate::app_state::AppState;
use crate::error::Result;
use crate::pr_review::PrLocator;

#[tauri::command]
pub(crate) async fn list_pr_dependency_paths(
    input: PrLocator,
    commit: String,
    state: State<'_, AppState>,
) -> Result<Vec<String>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_pr_dependency_paths(input, commit)
        .await
}

#[tauri::command]
pub(crate) async fn search_pr_caller_files(
    input: PrLocator,
    symbol: String,
    definition: bool,
    state: State<'_, AppState>,
) -> Result<crate::pr_review::callers::CallerFiles> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .search_pr_caller_files(input, symbol, definition)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub(crate) async fn list_file_commits(
    input: crate::pr_review::ListFileCommitsInput,
    state: State<'_, AppState>,
) -> Result<Vec<crate::pr_review::FileCommit>> {
    state
        .provider_for_organization(input.pr.organization_id.as_deref())
        .await?
        .list_file_commits(input)
        .await
}
