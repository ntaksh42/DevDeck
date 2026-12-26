use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::db::{AppDatabase, CachedPr, CachedWorkItem, LocalSearchFilters};
use crate::error::{AppError, Result};
use crate::prs::PullRequestSummary;
use crate::work_items::WorkItemSummary;

const DEFAULT_LIMIT_PER_KIND: usize = 30;
const MAX_LIMIT_PER_KIND: usize = 100;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchLocalInput {
    pub organization_id: Option<String>,
    pub query: String,
    #[serde(default)]
    pub limit_per_kind: Option<usize>,
    #[serde(default)]
    pub project_name: Option<String>,
    #[serde(default)]
    pub pr_statuses: Option<Vec<String>>,
    #[serde(default)]
    pub wi_state: Option<String>,
    #[serde(default)]
    pub created_by: Option<String>,
    #[serde(default)]
    pub from_date: Option<String>,
    #[serde(default)]
    pub to_date: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchLocalResult {
    pub pull_requests: Vec<PullRequestSummary>,
    pub work_items: Vec<WorkItemSummary>,
    pub elapsed_ms: u64,
}

pub fn search_local_index(db: &AppDatabase, input: SearchLocalInput) -> Result<SearchLocalResult> {
    let started = Instant::now();
    let query = input.query.trim();
    if query.chars().count() > 200 {
        return Err(AppError::InvalidInput(
            "Search text must be 200 characters or fewer".into(),
        ));
    }
    let trim_opt = |value: Option<String>| {
        value
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    };
    let filters = LocalSearchFilters {
        project_name: trim_opt(input.project_name),
        pr_statuses: input
            .pr_statuses
            .unwrap_or_default()
            .into_iter()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| !s.is_empty())
            .collect(),
        wi_state: trim_opt(input.wi_state),
        created_by: trim_opt(input.created_by),
        from_date: trim_opt(input.from_date),
        to_date: trim_opt(input.to_date),
    };
    let has_filters = filters.project_name.is_some()
        || !filters.pr_statuses.is_empty()
        || filters.wi_state.is_some()
        || filters.created_by.is_some()
        || filters.from_date.is_some()
        || filters.to_date.is_some();
    if query.is_empty() && !has_filters {
        return Ok(SearchLocalResult {
            pull_requests: Vec::new(),
            work_items: Vec::new(),
            elapsed_ms: 0,
        });
    }
    let org = db.resolve_organization(input.organization_id.as_deref())?;
    let limit = input
        .limit_per_kind
        .unwrap_or(DEFAULT_LIMIT_PER_KIND)
        .clamp(1, MAX_LIMIT_PER_KIND);
    let (prs, wis) = db.search_local_index(&org.id, query, &filters, limit)?;
    Ok(SearchLocalResult {
        pull_requests: prs.into_iter().map(cached_pr_to_summary).collect(),
        work_items: wis.into_iter().map(cached_wi_to_summary).collect(),
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

fn cached_pr_to_summary(pr: CachedPr) -> PullRequestSummary {
    PullRequestSummary {
        organization_id: pr.org_id,
        project_id: pr.project_id,
        project_name: pr.project_name,
        repository_id: pr.repository_id,
        repository_name: pr.repository_name,
        pull_request_id: pr.pull_request_id,
        title: pr.title,
        status: pr.status,
        created_by: pr.created_by,
        creation_date: pr.creation_date,
        closed_date: None,
        source_ref_name: pr.source_ref_name,
        target_ref_name: pr.target_ref_name,
        web_url: pr.web_url,
        is_draft: pr.is_draft,
    }
}

fn cached_wi_to_summary(wi: CachedWorkItem) -> WorkItemSummary {
    WorkItemSummary {
        organization_id: wi.org_id,
        project_id: wi.project_id,
        project_name: wi.project_name,
        id: wi.id,
        title: wi.title,
        work_item_type: wi.work_item_type,
        state: wi.state,
        assigned_to: wi.assigned_to,
        assigned_to_unique_name: wi.assigned_to_unique_name,
        changed_date: wi.changed_date,
        web_url: wi.web_url,
        tags: wi.tags,
        extra_fields: Vec::new(),
        depth: None,
        has_active_pull_request: false,
        has_draft_pull_request: false,
        pull_request_ids: Vec::new(),
    }
}
