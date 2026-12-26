use tauri::State;

use crate::app_state::AppState;
use crate::error::Result;
use crate::search::{SearchAllInput, SearchAllResult};
use crate::search_code::{CodeSearchResults, SearchCodeInput};
use crate::search_local::{self, SearchLocalInput, SearchLocalResult};

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn search_all(
    input: SearchAllInput,
    state: State<'_, AppState>,
) -> Result<SearchAllResult> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .search_all(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn search_code(
    input: SearchCodeInput,
    state: State<'_, AppState>,
) -> Result<CodeSearchResults> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .search_code(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub fn search_local_index(
    input: SearchLocalInput,
    state: State<'_, AppState>,
) -> Result<SearchLocalResult> {
    search_local::search_local_index(&state.db, input)
}
