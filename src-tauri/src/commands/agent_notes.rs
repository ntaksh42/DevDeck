use serde::Deserialize;
use tauri::State;

use crate::agent_notes::{
    AgentAsk, AgentNote, AgentNoteSummary, CreateAgentNoteInput, DeleteAgentNoteInput,
    ListAgentNotesInput, NoteTarget, PostAgentProposalInput, ReplyAgentNoteInput,
    RestoreAgentNoteInput, RunAgentInput, SetAgentNoteStatusInput, SubmitAgentNoteDraftsInput,
    SummarizeAgentNotesInput, UpdateAgentNoteInput,
};
use crate::app_state::{ensure_write_enabled, run_blocking, AppState};
use crate::error::{AppError, Result};
use crate::pr_review::{PostPullRequestCommentInput, PrChangedFile, PrLocator};
use crate::work_items::AddWorkItemCommentInput;

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_agent_notes(
    input: ListAgentNotesInput,
    state: State<'_, AppState>,
) -> Result<Vec<AgentNote>> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.list(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state, input))]
pub async fn create_agent_note(
    input: CreateAgentNoteInput,
    state: State<'_, AppState>,
) -> Result<AgentNote> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.create(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn delete_agent_note(
    input: DeleteAgentNoteInput,
    state: State<'_, AppState>,
) -> Result<()> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.delete(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state, input))]
pub async fn reply_agent_note(
    input: ReplyAgentNoteInput,
    state: State<'_, AppState>,
) -> Result<AgentNote> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.reply(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state, input))]
pub async fn update_agent_note(
    input: UpdateAgentNoteInput,
    state: State<'_, AppState>,
) -> Result<AgentNote> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.update(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn set_agent_note_status(
    input: SetAgentNoteStatusInput,
    state: State<'_, AppState>,
) -> Result<AgentNote> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.set_status(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn restore_agent_note(
    input: RestoreAgentNoteInput,
    state: State<'_, AppState>,
) -> Result<()> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.restore(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn submit_agent_note_drafts(
    input: SubmitAgentNoteDraftsInput,
    state: State<'_, AppState>,
) -> Result<usize> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.submit_drafts(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn summarize_agent_notes(
    input: SummarizeAgentNotesInput,
    state: State<'_, AppState>,
) -> Result<Vec<AgentNoteSummary>> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.summarize(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn run_agent(input: RunAgentInput, state: State<'_, AppState>) -> Result<()> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.run_agent(input)).await
}

#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn list_agent_asks(state: State<'_, AppState>) -> Result<Vec<AgentAsk>> {
    let service = state.agent_notes.clone();
    run_blocking(move || service.list_asks()).await
}

/// A proposed agent comment to post, with where it goes. The target must be
/// the note's own item: the locator is checked against the note's id.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PostAgentCommentInput {
    #[serde(flatten)]
    pub proposal: PostAgentProposalInput,
    pub organization_id: Option<String>,
    pub project_id: String,
    /// Pull request notes only.
    pub repository_id: Option<String>,
    /// Pull request notes only: reply in this thread instead of opening one.
    pub thread_id: Option<i64>,
}

/// The provider's own path of the changed file a proposal names. Proposals
/// start with a slash; GitHub's file paths do not.
fn changed_file_path<'a>(files: &'a [PrChangedFile], path: &str) -> Option<&'a str> {
    files
        .iter()
        .map(|file| file.path.as_str())
        .find(|changed| changed.trim_start_matches('/') == path.trim_start_matches('/'))
}

/// Posts a comment the agent proposed in a note, signed with the agent's name,
/// and records it in the note so it is posted once.
#[tauri::command]
#[tracing::instrument(skip(state))]
pub async fn post_agent_comment(
    input: PostAgentCommentInput,
    state: State<'_, AppState>,
) -> Result<()> {
    ensure_write_enabled(&state).await?;
    let proposal = input.proposal.clone();
    let service = state.agent_notes.clone();
    let prepared = run_blocking(move || service.prepare_post(proposal)).await?;

    let provider = state
        .provider_for_organization(input.organization_id.as_deref())
        .await?;
    let reference = match input.proposal.target {
        NoteTarget::PullRequest => {
            let repository_id = input.repository_id.ok_or_else(|| {
                AppError::InvalidInput("repositoryId is required for a pull request".to_string())
            })?;
            let pull_request_id = input.proposal.item_id;
            let pr = || PrLocator {
                organization_id: input.organization_id.clone(),
                project_id: input.project_id.clone(),
                repository_id: repository_id.clone(),
                pull_request_id,
            };
            // A line comment opens its own thread on a file the pull request changes.
            let (thread_id, file_path, right_line) = match &prepared.location {
                Some((path, line)) => {
                    let changes = provider.list_pull_request_changes(pr()).await?;
                    let changed = changed_file_path(&changes.files, path).ok_or_else(|| {
                        AppError::InvalidInput(format!(
                            "{path} is not changed by this pull request"
                        ))
                    })?;
                    (None, Some(changed.to_string()), Some(*line))
                }
                None => (input.thread_id, None, None),
            };
            let thread = provider
                .post_pull_request_comment(PostPullRequestCommentInput {
                    pr: pr(),
                    thread_id,
                    content: prepared.body.clone(),
                    file_path,
                    right_line,
                    right_line_end: None,
                    right_offset: None,
                    right_offset_end: None,
                    left_line: None,
                    left_line_end: None,
                    left_offset: None,
                    left_offset_end: None,
                    iteration_id: None,
                    compare_to: None,
                    change_tracking_id: None,
                })
                .await?;
            format!("thread-{}", thread.id)
        }
        NoteTarget::WorkItem => {
            let comment = provider
                .add_work_item_comment(AddWorkItemCommentInput {
                    organization_id: input.organization_id,
                    project_id: input.project_id,
                    work_item_id: input.proposal.item_id,
                    markdown: prepared.body.clone(),
                })
                .await?;
            format!("comment-{}", comment.id)
        }
        NoteTarget::Ask => unreachable!("prepare_post rejects ask notes"),
    };
    let service = state.agent_notes.clone();
    run_blocking(move || service.record_posted(prepared, &reference)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn changed(path: &str) -> PrChangedFile {
        PrChangedFile {
            path: path.to_string(),
            change_type: "edit".to_string(),
            original_path: None,
            content_id: None,
            change_tracking_id: None,
        }
    }

    #[test]
    fn a_proposal_path_matches_azure_devops_and_github_files() {
        // Proposals always start with a slash; GitHub's file paths never do.
        let azure = [changed("/src/a.ts")];
        let github = [changed("src/a.ts")];
        assert_eq!(changed_file_path(&azure, "/src/a.ts"), Some("/src/a.ts"));
        assert_eq!(changed_file_path(&github, "/src/a.ts"), Some("src/a.ts"));
        assert_eq!(changed_file_path(&github, "/src/b.ts"), None);
    }
}
