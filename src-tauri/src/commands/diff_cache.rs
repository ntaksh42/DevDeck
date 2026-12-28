use crate::{app_state::AppState, error::Result, pr_review::GetPullRequestFileDiffInput};
use tauri::State;
#[tauri::command]
pub(crate) async fn get_pull_request_file_diff(
    mut input: GetPullRequestFileDiffInput,
    state: State<'_, AppState>,
) -> Result<crate::db::diff_cache::Response> {
    use crate::{
        app_state::run_blocking,
        db::diff_cache::{Entry, Response},
    };
    let db = state.db.clone();
    let (org, request, entry, hit) = run_blocking(move || {
        let org = db.resolve_organization(input.pr.organization_id.as_deref())?;
        input.pr.organization_id = Some(org.id.clone());
        let entry = Entry::new(&org, &input);
        let hit = entry.as_ref().and_then(|e| e.read(&db));
        Ok((org, input, entry, hit))
    })
    .await?;
    if let Some(hit) = hit {
        return Ok(hit);
    }
    let file = state
        .provider_for(org)
        .get_pull_request_file_diff(request)
        .await?;
    let db = state.db.clone();
    run_blocking(move || {
        let cache_id = entry.and_then(|e| e.store(&db, &file));
        Ok(Response {
            file,
            cache_id,
            cached_plan: None,
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn save_pull_request_diff_plan(
    id: String,
    plan: String,
    state: State<'_, AppState>,
) -> Result<bool> {
    let db = state.db.clone();
    crate::app_state::run_blocking(move || {
        Ok(crate::db::diff_cache::save_plan(&db, &id, &plan).is_some())
    })
    .await
}
