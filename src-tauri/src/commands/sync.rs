use tauri::State;
use tokio::sync::oneshot;

use crate::app_state::{AppState, TriggerSyncInput};
use crate::error::{AppError, Result};
use crate::sync::{SyncScope, SyncTrigger};

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn trigger_sync(
    input: Option<TriggerSyncInput>,
    state: State<'_, AppState>,
) -> Result<()> {
    let (tx, rx) = oneshot::channel();
    let rebuild = input
        .as_ref()
        .is_some_and(|input| input.rebuild_pull_requests);
    let rebuild_prs_for = if rebuild {
        let db = state.db.clone();
        Some(
            crate::app_state::run_blocking(move || {
                let org = db.resolve_organization(None)?;
                if org.provider_kind != "azdo" {
                    return Err(AppError::InvalidInput(
                        "PR cache rebuild requires an Azure DevOps connection.".into(),
                    ));
                }
                Ok(org.id)
            })
            .await?,
        )
    } else {
        None
    };
    let force = input.as_ref().is_some_and(|input| input.force);
    state
        .sync_trigger
        .send(SyncTrigger {
            scope: input
                .and_then(|input| input.scope)
                .unwrap_or(SyncScope::All),
            force,
            rebuild_prs_for,
            done: tx,
        })
        .await
        .map_err(|error| AppError::InvalidInput(format!("sync runner stopped: {error}")))?;
    rx.await
        .map_err(|error| AppError::InvalidInput(format!("sync runner stopped: {error}")))?;
    Ok(())
}
