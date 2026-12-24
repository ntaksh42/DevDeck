//! On-demand active PR snapshot: complete paging, reused briefly between keystrokes.
use super::{search::live_pr_to_summary, PullRequestService, PullRequestSummary};
use crate::{
    auth::client_for_organization,
    db::Organization,
    error::{AppError, Result},
};
use azdo_client::AdoClient;
use futures_util::{stream, StreamExt};
use std::{
    collections::HashMap,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::Mutex;

const PARALLEL_PROJECTS: usize = 4;

pub(super) type PalettePrCache = Arc<Mutex<HashMap<String, Snapshot>>>;
#[derive(Debug)]
pub(super) struct Snapshot {
    fetched_at: Instant,
    rows: Vec<PullRequestSummary>,
}

impl PullRequestService {
    pub(crate) async fn search_palette(
        &self,
        org_id: &str,
        query: &str,
        linked: bool,
    ) -> Result<(Vec<PullRequestSummary>, Vec<String>)> {
        let org = self.resolve_organization(Some(org_id))?;
        let client = client_for_organization(&org, &self.secrets)?;
        self.search_palette_with_client(&client, &org, query, linked)
            .await
    }

    pub(crate) async fn search_palette_with_client(
        &self,
        client: &AdoClient,
        org: &Organization,
        query: &str,
        linked: bool,
    ) -> Result<(Vec<PullRequestSummary>, Vec<String>)> {
        // Only bare digits are an id: "-5" or "+5" is text to search for.
        let id = Some(query)
            .filter(|q| q.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|q| q.parse::<i32>().ok());
        if let Some(id) = id {
            let pr = client.get_pull_request_by_id(i64::from(id)).await?;
            return Ok((
                pr.filter(|p| linked || p.status == "active")
                    .and_then(|p| live_pr_to_summary(org, "", "", p))
                    .into_iter()
                    .collect(),
                Vec::new(),
            ));
        }
        if linked {
            return Err(AppError::InvalidInput("Expected a PR number".into()));
        }
        // Coalesce overlapping requests, including those from superseded input.
        let mut cache = self.palette_cache.lock().await;
        if let Some(snapshot) = cache
            .get(&org.id)
            .filter(|s| s.fetched_at.elapsed() < Duration::from_secs(30))
        {
            return Ok((matching(&snapshot.rows, query), Vec::new()));
        }
        let projects = self.projects.list(client, &org.id).await?;
        let mut rows = Vec::new();
        let mut warnings = Vec::new();
        let mut successful = 0;
        let mut answers = stream::iter(projects)
            .map(|project| async move {
                let result = client.list_palette_active_pull_requests(&project.id).await;
                (project, result)
            })
            .buffered(PARALLEL_PROJECTS);
        while let Some((project, result)) = answers.next().await {
            match result {
                Ok(prs) => {
                    successful += 1;
                    rows.extend(
                        prs.into_iter()
                            .filter(|p| p.status == "active")
                            .filter_map(|p| live_pr_to_summary(org, &project.id, &project.name, p)),
                    );
                }
                Err(error) => {
                    warnings.push(format!("PR search in {} failed: {error}", project.name))
                }
            }
        }
        if successful == 0 && !warnings.is_empty() {
            return Err(AppError::AzureDevOps(warnings.join("; ")));
        }
        let hits = matching(&rows, query);
        // Incomplete snapshots must be retried, never silently reused as complete.
        if warnings.is_empty() {
            cache.insert(
                org.id.clone(),
                Snapshot {
                    fetched_at: Instant::now(),
                    rows,
                },
            );
        }
        Ok((hits, warnings))
    }
}

fn matching(rows: &[PullRequestSummary], query: &str) -> Vec<PullRequestSummary> {
    let needle = query.to_lowercase();
    rows.iter()
        .filter(|p| p.title.to_lowercase().contains(&needle))
        .cloned()
        .collect()
}
