use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};

use chrono::Utc;
use serde::Deserialize;

use super::runner::wait_child;
use super::state::{history_path, History, TIMEOUT_SECS};
use crate::agent_notes::{
    AgentNoteService, CreateAgentNoteInput, ListAgentNotesInput, NoteTarget, RunAgentInput,
};
use crate::db::AppDatabase;
use crate::error::{AppError, Result};

/// Admits one request at a time and keeps the last ask ID handed out.
static LAST_ASK_ID: Mutex<i64> = Mutex::new(0);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineInvestigation {
    organization_id: String,
    project_id: String,
    build_id: i64,
    body: String,
    context: String,
    context_document: String,
}

struct Request {
    ask_id: i64,
    body: String,
    context: String,
    context_document: String,
}

pub fn start(db: &AppDatabase, input: PipelineInvestigation) -> Result<bool> {
    let settings = db.get_app_settings()?;
    if !settings.auto_agent_pipelines_enabled || settings.read_only_validation_mode_enabled {
        return Ok(false);
    }
    let path = history_path(
        db,
        &input.organization_id,
        &input.project_id,
        NoteTarget::Ask,
        input.build_id,
    );
    let mut last_ask_id = LAST_ASK_ID.lock().map_err(|_| state_unavailable())?;
    if !History::read(&path)?.runs.is_empty() {
        return Ok(false);
    }
    let since = Utc::now() - chrono::Duration::hours(1);
    let recent = super::work::pipeline_histories(db)
        .into_iter()
        .filter_map(|path| History::read(&path).ok())
        .flat_map(|history| history.runs.into_iter().take(1))
        .filter(|run| run.started_at > since)
        .take(5)
        .count();
    if recent >= 5 {
        return Ok(false);
    }

    // Manual ask IDs use a formatted local timestamp. Reserve a millisecond ID for
    // each automatically submitted request.
    *last_ask_id = Utc::now().timestamp_millis().max(*last_ask_id + 1);
    let request = Request {
        ask_id: *last_ask_id,
        body: input.body,
        context: input.context,
        context_document: input.context_document,
    };
    launch(db, path, request)?;
    Ok(true)
}

fn launch(db: &AppDatabase, path: PathBuf, request: Request) -> Result<()> {
    let mut history = History::read(&path)?;
    history.begin(None, None, Utc::now());
    history.save(&path)?;
    let db = db.clone();
    tauri::async_runtime::spawn(async move {
        let _permit = super::BATCH_SLOT
            .acquire()
            .await
            .expect("agent semaphore stays open");
        let mut attempt = history;
        let log_path = path.with_extension(format!("{}.log", attempt.runs.len()));
        let current = attempt.runs.last_mut().expect("attempt started");
        current.started_at = Utc::now();
        current.log_path = Some(log_path.clone());
        let result = match attempt.save(&path) {
            Ok(()) => tauri::async_runtime::spawn_blocking(move || {
                if db.get_app_settings()?.read_only_validation_mode_enabled {
                    return Err(AppError::InvalidInput(
                        "Read-only validation mode is active.".into(),
                    ));
                }
                run(&AgentNoteService::new(db), request, &log_path)
            })
            .await
            .map_err(|error| AppError::InvalidInput(error.to_string()))
            .and_then(|result| result),
            Err(error) => Err(error),
        };
        let (error, code) = match result {
            Ok(code) => (None, code),
            Err(error) => (Some(error.to_string()), None),
        };
        attempt.finish(error.is_none(), error, code);
        if let Err(error) = attempt.save(&path) {
            tracing::warn!(%error, "could not save pipeline investigation outcome");
        }
    });
    Ok(())
}

fn run(service: &AgentNoteService, request: Request, log_path: &Path) -> Result<Option<i32>> {
    let list = || {
        service.list(ListAgentNotesInput {
            target: NoteTarget::Ask,
            item_id: request.ask_id,
        })
    };
    let id = match list()?.into_iter().next() {
        Some(note) if note.status == "done" => return Ok(None),
        Some(note) => note.id,
        None => {
            service
                .create(CreateAgentNoteInput {
                    target: NoteTarget::Ask,
                    item_id: request.ask_id,
                    body: request.body,
                    quote: None,
                    quote_prefix: None,
                    quote_suffix: None,
                    quote_offset: None,
                    result_file: None,
                    result_hash: None,
                    kind: Some("investigate".into()),
                    context: Some(request.context),
                    context_document: Some(request.context_document),
                    draft: false,
                })?
                .id
        }
    };
    let child = service.run_agent_tracked(
        RunAgentInput {
            target: NoteTarget::Ask,
            item_id: request.ask_id,
            repository_name: None,
            agent: None,
            model: None,
        },
        log_path,
    )?;
    let status = wait_child(child, TIMEOUT_SECS)?;
    if !status.success() {
        return Err(AppError::InvalidInput(format!(
            "Agent exited with {status}"
        )));
    }
    if !list()?
        .iter()
        .any(|note| note.id == id && note.status == "done")
    {
        return Err(AppError::InvalidInput(
            "Agent did not finish the investigation note.".into(),
        ));
    }
    Ok(status.code())
}

fn state_unavailable() -> AppError {
    AppError::InvalidInput("Pipeline investigation state is unavailable.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(id: i64) -> PipelineInvestigation {
        PipelineInvestigation {
            organization_id: "org".into(),
            project_id: "project".into(),
            build_id: id,
            body: "Investigate the failed build".into(),
            context: "CI pipeline".into(),
            context_document: "Failed step".into(),
        }
    }

    #[tokio::test]
    async fn a_build_is_investigated_once_and_its_failure_is_recorded() {
        let dir = tempfile::tempdir().unwrap();
        let db = AppDatabase::new(dir.path().join("db.sqlite3"));
        db.initialize().unwrap();
        assert!(!start(&db, input(42)).unwrap());
        let mut settings = db.get_app_settings().unwrap();
        settings.auto_agent_pipelines_enabled = true;
        settings.agent_workspace_path = Some(dir.path().join("missing").to_string_lossy().into());
        db.update_app_settings(settings).unwrap();

        assert!(start(&db, input(42)).unwrap());
        assert!(!start(&db, input(42)).unwrap());
        let path = history_path(&db, "org", "project", NoteTarget::Ask, 42);
        let error = tokio::time::timeout(std::time::Duration::from_secs(5), async {
            loop {
                let history = History::read(&path).unwrap();
                if history.failures() == 1 {
                    return history.runs[0].error.clone().unwrap();
                }
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
        })
        .await
        .expect("pipeline attempt records its outcome");
        assert!(error.contains("workspace folder"));
        assert!(!start(&db, input(42)).unwrap());
    }
}
