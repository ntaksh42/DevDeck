use std::sync::Arc;

use serde::Deserialize;
use tauri::State;
use tokio::sync::{mpsc, RwLock};

use crate::agent_notes::AgentNoteService;
use crate::db::{AppDatabase, Organization};
use crate::error::{AppError, Result};
use crate::orgs::OrganizationService;
use crate::pipelines::PipelineService;
use crate::pr_review::PrReviewService;
use crate::project_info::ProjectInfoService;
use crate::providers::{AzdoProvider, GithubProvider, Provider};
use crate::prs::PullRequestService;
use crate::repos::RepoService;
use crate::secrets::SecretStore;
use crate::settings::SettingsService;
use crate::snooze::SnoozeService;
use crate::sync::{SyncScope, SyncTrigger};
use crate::wiki::WikiService;
use crate::work_items::WorkItemService;

#[derive(Clone)]
pub(crate) struct AppState {
    pub(crate) db: AppDatabase,
    pub(crate) organizations: OrganizationService,
    pub(crate) pull_requests: PullRequestService,
    pub(crate) pr_review: PrReviewService,
    pub(crate) work_items: WorkItemService,
    pub(crate) pipelines: PipelineService,
    pub(crate) repos: RepoService,
    pub(crate) wiki: WikiService,
    pub(crate) project_info: ProjectInfoService,
    pub(crate) settings: SettingsService,
    pub(crate) agent_notes: AgentNoteService,
    pub(crate) snooze: SnoozeService,
    pub(crate) sync_trigger: mpsc::Sender<SyncTrigger>,
    /// The API-layer provider for the active connection. Built lazily from the
    /// active organization and swapped when the active connection changes, so
    /// the command layer talks to one platform at a time without knowing which.
    pub(crate) active_provider: Arc<RwLock<Option<Arc<dyn Provider>>>>,
}

impl AppState {
    pub(crate) async fn provider_for_organization(
        &self,
        organization_id: Option<&str>,
    ) -> Result<Arc<dyn Provider>> {
        let Some(organization_id) = organization_id else {
            return self.provider().await;
        };
        let id = organization_id.to_owned();
        let db = self.db.clone();
        let org = run_blocking(move || db.resolve_organization(Some(&id))).await?;
        Ok(self.provider_for(org))
    }

    /// Returns the provider for the active connection, building and caching it on
    /// first use.
    pub(crate) async fn provider(&self) -> Result<Arc<dyn Provider>> {
        if let Some(provider) = self.active_provider.read().await.clone() {
            return Ok(provider);
        }
        let provider = self.build_active_provider()?;
        *self.active_provider.write().await = Some(provider.clone());
        Ok(provider)
    }

    /// Rebuilds the cached provider from the current active organization. Call
    /// after the active connection changes or a connection is added/removed.
    pub(crate) async fn refresh_provider(&self) -> Result<()> {
        let provider = self.build_active_provider()?;
        *self.active_provider.write().await = Some(provider);
        Ok(())
    }

    /// Drops the cached provider so the next `provider()` rebuilds it. Used when
    /// the active connection may have gone away (e.g. it was deleted).
    pub(crate) async fn clear_provider(&self) {
        *self.active_provider.write().await = None;
    }

    fn build_active_provider(&self) -> Result<Arc<dyn Provider>> {
        let org = self.db.resolve_organization(None)?;
        Ok(self.provider_for(org))
    }

    pub(crate) fn provider_for(&self, org: Organization) -> Arc<dyn Provider> {
        match org.provider_kind.as_str() {
            "github" => Arc::new(GithubProvider::new(org, SecretStore)),
            _ => Arc::new(AzdoProvider::new(
                self.pull_requests.clone(),
                self.pr_review.clone(),
                self.work_items.clone(),
                self.repos.clone(),
                self.wiki.clone(),
                self.project_info.clone(),
                self.pipelines.clone(),
                self.db.clone(),
            )),
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TriggerSyncInput {
    pub(crate) scope: Option<SyncScope>,
    /// An explicit user refresh: bypass the shared-cache shortcut and hit the
    /// API. Automatic triggers (startup, window focus) leave this unset.
    #[serde(default)]
    pub(crate) force: bool,
    /// Rebuild the active connection's PR cache, including projects past the
    /// sync cap. Implies a live refresh for that connection.
    #[serde(default)]
    pub(crate) rebuild_pull_requests: bool,
}

// Keeps SQLite and file I/O off the main thread, where synchronous Tauri
// commands would otherwise block the UI event loop.
pub(crate) async fn run_blocking<T, F>(task: F) -> Result<T>
where
    F: FnOnce() -> Result<T> + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|error| AppError::Database(format!("background task failed: {error}")))?
}

pub(crate) async fn ensure_write_enabled(state: &State<'_, AppState>) -> Result<()> {
    let settings = state.settings.clone();
    let read_only =
        run_blocking(move || Ok(settings.get()?.read_only_validation_mode_enabled)).await?;
    if read_only {
        return Err(AppError::InvalidInput(
            "Read-only validation mode is enabled. Disable it in Settings to write to Azure DevOps."
                .to_string(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[tokio::test]
    async fn explicit_organization_selects_its_provider_without_changing_the_active_one() {
        let file = tempfile::NamedTempFile::new().unwrap();
        let db = AppDatabase::new(file.path().to_path_buf());
        db.initialize().unwrap();
        for (id, kind) in [("contoso", "azdo"), ("github:demo", "github")] {
            db.upsert_organization(crate::db::OrganizationDraft {
                id: id.into(),
                name: id.into(),
                display_name: None,
                base_url: format!("https://example.test/{kind}"),
                auth_provider: "pat".into(),
                credential_key: format!("test:{id}"),
                authenticated_user_id: None,
                authenticated_user_display_name: None,
                authenticated_user_unique_name: None,
                provider_kind: kind.into(),
            })
            .unwrap();
        }
        db.set_active_organization_id(Some("github:demo")).unwrap();
        let (sync_trigger, _) = mpsc::channel(1);
        let state = AppState {
            db: db.clone(),
            organizations: OrganizationService::new(db.clone(), SecretStore),
            pull_requests: PullRequestService::new(db.clone(), SecretStore),
            pr_review: PrReviewService::new(db.clone(), SecretStore),
            work_items: WorkItemService::new(db.clone(), SecretStore),
            pipelines: PipelineService::new(db.clone(), SecretStore),
            repos: RepoService::new(db.clone(), SecretStore),
            wiki: WikiService::new(db.clone(), SecretStore),
            project_info: ProjectInfoService::new(db.clone(), SecretStore),
            settings: SettingsService::new(db.clone()),
            agent_notes: AgentNoteService::new(db.clone()),
            snooze: SnoozeService::new(db.clone()),
            sync_trigger,
            active_provider: Arc::new(RwLock::new(None)),
        };

        assert_eq!(
            state.provider().await.unwrap().capabilities().kind,
            "github"
        );
        assert!(
            !state
                .provider()
                .await
                .unwrap()
                .capabilities()
                .work_item_queries
        );
        let target = state
            .provider_for_organization(Some("contoso"))
            .await
            .unwrap();
        assert_eq!(target.capabilities().kind, "azdo");
        assert_eq!(
            state.provider().await.unwrap().capabilities().kind,
            "github"
        );
        assert!(state
            .provider_for_organization(Some("missing"))
            .await
            .is_err());
    }

    #[test]
    fn trigger_sync_input_rejects_unknown_scope() {
        assert!(serde_json::from_value::<TriggerSyncInput>(json!({
            "scope": "myReviews"
        }))
        .is_ok());
        assert!(serde_json::from_value::<TriggerSyncInput>(json!({
            "scope": "notARealScope"
        }))
        .is_err());
    }

    #[test]
    fn trigger_sync_input_force_defaults_to_false() {
        let input = serde_json::from_value::<TriggerSyncInput>(json!({ "scope": "all" })).unwrap();
        assert!(!input.force);
        let input = serde_json::from_value::<TriggerSyncInput>(json!({ "force": true })).unwrap();
        assert!(input.force);
    }
}
