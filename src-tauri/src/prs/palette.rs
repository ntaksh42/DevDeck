//! On-demand active PR snapshot: complete paging, reused briefly between keystrokes.
use super::{search::live_pr_to_summary, PullRequestService, PullRequestSummary};
use crate::{
    auth::client_for_organization,
    db::Organization,
    error::{AppError, Result},
    search::NormalizedSearchFilters,
};
use azdo_client::{AdoClient, PullRequestPageCriteria, PullRequestStatus};
use futures_util::{stream, StreamExt};
use std::{
    collections::{HashMap, HashSet},
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::sync::Mutex;

const PARALLEL_PROJECTS: usize = 4;
const FILTERED_PR_TOP: u32 = 100;

pub(super) type PalettePrCache = Arc<Mutex<HashMap<String, Snapshot>>>;
#[derive(Debug)]
pub(super) struct Snapshot {
    fetched_at: Instant,
    rows: Vec<PullRequestSummary>,
}

impl PullRequestService {
    pub(crate) async fn search_with_filters(
        &self,
        org_id: &str,
        query: &str,
        linked: bool,
        filters: &NormalizedSearchFilters,
    ) -> Result<(Vec<PullRequestSummary>, Vec<String>)> {
        if linked || (filters.is_pr_active_only() && !filters.has_item_filters()) {
            return self.search_palette(org_id, query, linked).await;
        }
        let org = self.resolve_organization(Some(org_id))?;
        let client = client_for_organization(&org, &self.secrets)?;
        self.search_with_filters_and_client(&client, &org, query, filters)
            .await
    }

    pub(crate) async fn search_with_filters_and_client(
        &self,
        client: &AdoClient,
        org: &Organization,
        query: &str,
        filters: &NormalizedSearchFilters,
    ) -> Result<(Vec<PullRequestSummary>, Vec<String>)> {
        let id = Some(query)
            .filter(|q| !q.is_empty() && q.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|q| q.parse::<i32>().ok());
        if let Some(id) = id {
            let pr = client.get_pull_request_by_id(i64::from(id)).await?;
            let allowed: Vec<&str> = if filters.pr_statuses.is_empty() {
                vec!["active"]
            } else {
                filters.pr_statuses.iter().map(String::as_str).collect()
            };
            let rows = pr
                .filter(|p| allowed.iter().any(|s| s.eq_ignore_ascii_case(&p.status)))
                .and_then(|p| live_pr_to_summary(org, "", "", p))
                .into_iter()
                .filter(|row| matches_pr_filters(row, "", filters))
                .collect();
            return Ok((rows, Vec::new()));
        }
        if filters.is_pr_active_only() {
            let (rows, warnings) = self
                .search_palette_with_client(client, org, query, false)
                .await?;
            let filtered = rows
                .into_iter()
                .filter(|row| matches_pr_filters(row, query, filters))
                .collect();
            return Ok((filtered, warnings));
        }
        let all_projects = self.projects.list(client, &org.id).await?;
        let projects: Vec<_> = match filters.project_name.as_deref() {
            Some(target) => all_projects
                .into_iter()
                .filter(|project| project.name.eq_ignore_ascii_case(target))
                .collect(),
            None => all_projects,
        };
        if projects.is_empty() {
            return Ok((Vec::new(), Vec::new()));
        }
        let statuses: Vec<PullRequestStatus> = if filters.pr_statuses.is_empty() {
            vec![PullRequestStatus::Active]
        } else {
            filters
                .pr_statuses
                .iter()
                .filter_map(|status| match status.as_str() {
                    "active" => Some(PullRequestStatus::Active),
                    "completed" => Some(PullRequestStatus::Completed),
                    "abandoned" => Some(PullRequestStatus::Abandoned),
                    _ => None,
                })
                .collect()
        };
        let min_time = filters
            .from_date
            .as_deref()
            .map(|date| format!("{date}T00:00:00Z"));
        let max_time = filters
            .to_date
            .as_deref()
            .map(|date| format!("{date}T23:59:59Z"));
        let tasks: Vec<_> = projects
            .into_iter()
            .flat_map(|project| {
                statuses
                    .iter()
                    .copied()
                    .map(move |status| (project.clone(), status))
            })
            .collect();
        let mut rows = Vec::new();
        let mut seen = HashSet::new();
        let mut warnings = Vec::new();
        let mut successful = 0;
        let min_ref = min_time.as_deref();
        let max_ref = max_time.as_deref();
        let mut answers = stream::iter(tasks)
            .map(|(project, status)| async move {
                let criteria = PullRequestPageCriteria {
                    project: Some(&project.id),
                    repository: None,
                    status,
                    author: None,
                    reviewer: None,
                    target: None,
                    min_time: min_ref,
                    max_time: max_ref,
                    date_basis: "created",
                    skip: 0,
                    top: FILTERED_PR_TOP,
                };
                let result = client.search_pull_request_page(&criteria).await;
                (project, status, result)
            })
            .buffered(PARALLEL_PROJECTS);
        while let Some((project, status, result)) = answers.next().await {
            match result {
                Ok(prs) => {
                    successful += 1;
                    for pr in prs {
                        if let Some(summary) =
                            live_pr_to_summary(org, &project.id, &project.name, pr)
                        {
                            let key = (
                                summary.project_id.clone(),
                                summary.repository_id.clone(),
                                summary.pull_request_id,
                            );
                            if seen.insert(key) && matches_pr_filters(&summary, query, filters) {
                                rows.push(summary);
                            }
                        }
                    }
                }
                Err(error) => warnings.push(format!(
                    "PR search ({}) in {} failed: {error}",
                    status.as_query_value(),
                    project.name
                )),
            }
        }
        if successful == 0 && !warnings.is_empty() {
            return Err(AppError::AzureDevOps(warnings.join("; ")));
        }
        Ok((rows, warnings))
    }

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

fn matches_pr_filters(
    row: &PullRequestSummary,
    query: &str,
    filters: &NormalizedSearchFilters,
) -> bool {
    if !query.is_empty() && !row.title.to_lowercase().contains(&query.to_lowercase()) {
        return false;
    }
    if let Some(project) = filters.project_name.as_deref() {
        if !row.project_name.eq_ignore_ascii_case(project) {
            return false;
        }
    }
    if let Some(author) = filters.created_by.as_deref() {
        let needle = author.to_lowercase();
        let matches_author = row
            .created_by
            .as_deref()
            .is_some_and(|value| value.to_lowercase().contains(&needle));
        if !matches_author {
            return false;
        }
    }
    let created_day = row.creation_date.get(..10).unwrap_or(&row.creation_date);
    if let Some(from) = filters.from_date.as_deref() {
        if created_day < from {
            return false;
        }
    }
    if let Some(to) = filters.to_date.as_deref() {
        if created_day > to {
            return false;
        }
    }
    true
}
