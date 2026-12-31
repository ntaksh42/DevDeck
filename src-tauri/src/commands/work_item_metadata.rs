//! What a project defines for its work items: types, states, fields, paths and queries.

use tauri::State;

use crate::app_state::AppState;
use crate::error::Result;
use crate::work_items::{
    ClassificationNodesResult, GetSavedQueryInput, ListClassificationNodesInput,
    ListProjectQueriesInput, ListWorkItemFieldAllowedValuesInput, ListWorkItemFieldsInput,
    ListWorkItemTypeStatesInput, ListWorkItemTypesInput, ProjectQueryOption, SavedQueryResult,
    WorkItemFieldOption,
};

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_work_item_types(
    input: ListWorkItemTypesInput,
    state: State<'_, AppState>,
) -> Result<Vec<String>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_work_item_types(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_work_item_field_allowed_values(
    input: ListWorkItemFieldAllowedValuesInput,
    state: State<'_, AppState>,
) -> Result<Vec<String>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_work_item_field_allowed_values(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_work_item_type_states(
    input: ListWorkItemTypeStatesInput,
    state: State<'_, AppState>,
) -> Result<Vec<String>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_work_item_type_states(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_work_item_fields(
    input: ListWorkItemFieldsInput,
    state: State<'_, AppState>,
) -> Result<Vec<WorkItemFieldOption>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_work_item_fields(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_classification_nodes(
    input: ListClassificationNodesInput,
    state: State<'_, AppState>,
) -> Result<ClassificationNodesResult> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_classification_nodes(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn get_saved_query(
    input: GetSavedQueryInput,
    state: State<'_, AppState>,
) -> Result<SavedQueryResult> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .get_saved_query(input)
        .await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_project_queries(
    input: ListProjectQueriesInput,
    state: State<'_, AppState>,
) -> Result<Vec<ProjectQueryOption>> {
    state
        .provider_for_organization(input.organization_id.as_deref())
        .await?
        .list_project_queries(input)
        .await
}
