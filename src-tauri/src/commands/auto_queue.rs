use tauri::State;

use crate::agent_notes::launch::AgentKind;
use crate::app_state::{run_blocking, AppState};
use crate::auto_agent::queue::{self, AutoQueueTarget, WorkItemTarget};
use crate::error::Result;

#[tauri::command]
#[tracing::instrument(skip(state, input))]
pub async fn start_pipeline_investigation(
    input: crate::auto_agent::pipeline::PipelineInvestigation,
    state: State<'_, AppState>,
) -> Result<bool> {
    let db = state.db.clone();
    run_blocking(move || crate::auto_agent::pipeline::start(&db, input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn run_assigned_work_item_investigations(
    agent: Option<AgentKind>,
    state: State<'_, AppState>,
) -> Result<usize> {
    let db = state.db.clone();
    run_blocking(move || queue::run_assigned_work_items(&db, agent)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn run_work_item_investigations(
    input: Vec<WorkItemTarget>,
    agent: Option<AgentKind>,
    state: State<'_, AppState>,
) -> Result<usize> {
    let db = state.db.clone();
    run_blocking(move || queue::run_work_items(&db, input, agent)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn run_auto_queue(
    input: Vec<AutoQueueTarget>,
    focus: Option<String>,
    state: State<'_, AppState>,
) -> Result<usize> {
    let db = state.db.clone();
    run_blocking(move || queue::run(&db, input, focus)).await
}
