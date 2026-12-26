use std::cmp::Ordering;

use chrono::{DateTime, NaiveDate};
use serde::{Deserialize, Serialize};

use crate::db::AppDatabase;
use crate::error::Result;
use crate::prs::{PullRequestService, PullRequestSummary};
use crate::work_items::{WorkItemService, WorkItemSummary};

const DEFAULT_LIMIT_PER_KIND: usize = 5;
const MAX_LIMIT_PER_KIND: usize = 50;

/// Orders two RFC3339 timestamps that may use different spellings of the same
/// instant (`+00:00` vs `Z`, with or without sub-second digits). Values that
/// cannot be parsed fall back to a string comparison, and absent values sort
/// last. Callers pass the arguments already swapped for a descending sort.
fn compare_timestamps_desc(left: Option<&str>, right: Option<&str>) -> Ordering {
    match (left, right) {
        (Some(left), Some(right)) => {
            match (
                DateTime::parse_from_rfc3339(left),
                DateTime::parse_from_rfc3339(right),
            ) {
                (Ok(left), Ok(right)) => left.cmp(&right),
                _ => left.cmp(right),
            }
        }
        // `None` is "no timestamp"; keep those at the end of a newest-first list.
        (Some(_), None) => Ordering::Greater,
        (None, Some(_)) => Ordering::Less,
        (None, None) => Ordering::Equal,
    }
}

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SearchKind {
    WorkItems,
    PullRequests,
    LinkedPullRequest,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchAllInput {
    pub organization_id: Option<String>,
    pub query: String,
    pub limit_per_kind: Option<usize>,
    pub kind: Option<SearchKind>,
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

#[derive(Debug, Clone, Default)]
pub(crate) struct NormalizedSearchFilters {
    pub project_name: Option<String>,
    pub pr_statuses: Vec<String>,
    pub wi_state: Option<String>,
    pub created_by: Option<String>,
    pub from_date: Option<String>,
    pub to_date: Option<String>,
}

impl NormalizedSearchFilters {
    pub(crate) fn from_input(input: &SearchAllInput) -> Result<Self> {
        let trim_opt = |value: &Option<String>| {
            value
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(ToOwned::to_owned)
        };
        let from_date = trim_opt(&input.from_date);
        let to_date = trim_opt(&input.to_date);
        let parsed_from = match from_date.as_deref() {
            Some(date) => Some(NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| {
                crate::error::AppError::InvalidInput(
                    "Invalid from date; expected YYYY-MM-DD".into(),
                )
            })?),
            None => None,
        };
        let parsed_to = match to_date.as_deref() {
            Some(date) => Some(NaiveDate::parse_from_str(date, "%Y-%m-%d").map_err(|_| {
                crate::error::AppError::InvalidInput("Invalid to date; expected YYYY-MM-DD".into())
            })?),
            None => None,
        };
        if let (Some(from), Some(to)) = (parsed_from, parsed_to) {
            if from > to {
                return Err(crate::error::AppError::InvalidInput(
                    "From date must be on or before to date".into(),
                ));
            }
        }
        let mut pr_statuses = Vec::new();
        for status in input.pr_statuses.as_deref().unwrap_or(&[]) {
            let normalized = status.trim().to_ascii_lowercase();
            match normalized.as_str() {
                "active" | "completed" | "abandoned" => {
                    if !pr_statuses.contains(&normalized) {
                        pr_statuses.push(normalized);
                    }
                }
                "" => {}
                other => {
                    return Err(crate::error::AppError::InvalidInput(format!(
                        "Unsupported pull request status: {other}"
                    )));
                }
            }
        }
        Ok(Self {
            project_name: trim_opt(&input.project_name),
            pr_statuses,
            wi_state: trim_opt(&input.wi_state),
            created_by: trim_opt(&input.created_by),
            from_date,
            to_date,
        })
    }

    pub(crate) fn is_pr_active_only(&self) -> bool {
        self.pr_statuses.is_empty()
            || (self.pr_statuses.len() == 1 && self.pr_statuses[0] == "active")
    }

    pub(crate) fn has_item_filters(&self) -> bool {
        self.project_name.is_some()
            || self.wi_state.is_some()
            || self.created_by.is_some()
            || self.from_date.is_some()
            || self.to_date.is_some()
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SearchAllTotals {
    pub work_items: usize,
    pub pull_requests: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchAllResult {
    pub work_items: Vec<WorkItemSummary>,
    pub pull_requests: Vec<PullRequestSummary>,
    /// Available hits, possibly bounded by the live query's limit + 1.
    pub totals: SearchAllTotals,
    pub warnings: Vec<String>,
}

pub async fn search_all(
    db: &AppDatabase,
    work_items: &WorkItemService,
    pull_requests: &PullRequestService,
    input: SearchAllInput,
) -> Result<SearchAllResult> {
    let query = input.query.trim();
    let filters = NormalizedSearchFilters::from_input(&input)?;
    let limit = input
        .limit_per_kind
        .unwrap_or(DEFAULT_LIMIT_PER_KIND)
        .clamp(1, MAX_LIMIT_PER_KIND);
    if query.is_empty() && !filters.has_item_filters() && filters.is_pr_active_only() {
        return finish_search(
            query,
            limit,
            input.kind,
            Ok(Vec::new()),
            Ok((Vec::new(), Vec::new())),
        );
    }
    if query.chars().count() > 200 {
        return Err(crate::error::AppError::InvalidInput(
            "Search text must be 200 characters or fewer".into(),
        ));
    }
    if !query.is_empty()
        && query.bytes().all(|b| b.is_ascii_digit())
        && query.parse::<i32>().ok().is_none_or(|id| id < 1)
    {
        return Err(crate::error::AppError::InvalidInput(
            "Enter a valid positive item ID".into(),
        ));
    }
    let org = db.resolve_organization(input.organization_id.as_deref())?;
    let wi_filters = filters.clone();
    let pr_filters = filters;
    let wi = async {
        if matches!(
            input.kind,
            Some(SearchKind::PullRequests | SearchKind::LinkedPullRequest)
        ) {
            return Ok(Vec::new());
        }
        tokio::time::timeout(
            std::time::Duration::from_secs(20),
            work_items.search_with_filters(&org.id, query, limit, &wi_filters),
        )
        .await
        .map_err(|_| {
            crate::error::AppError::AzureDevOps("Work item search timed out. Please retry.".into())
        })?
    };
    let pr = async {
        if input.kind == Some(SearchKind::WorkItems) {
            return Ok((Vec::new(), Vec::new()));
        }
        tokio::time::timeout(
            std::time::Duration::from_secs(20),
            pull_requests.search_with_filters(
                &org.id,
                query,
                input.kind == Some(SearchKind::LinkedPullRequest),
                &pr_filters,
            ),
        )
        .await
        .map_err(|_| {
            crate::error::AppError::AzureDevOps("PR search timed out. Please retry.".into())
        })?
    };
    let (wi, pr) = tokio::join!(wi, pr);
    finish_search(query, limit, input.kind, wi, pr)
}

fn finish_search(
    query: &str,
    limit: usize,
    kind: Option<SearchKind>,
    wi: Result<Vec<WorkItemSummary>>,
    pr: Result<(Vec<PullRequestSummary>, Vec<String>)>,
) -> Result<SearchAllResult> {
    let mut warnings = Vec::new();
    let mut success = 0;
    let mut work_items = match wi {
        Ok(rows) => {
            if !matches!(
                kind,
                Some(SearchKind::PullRequests | SearchKind::LinkedPullRequest)
            ) {
                success += 1;
            }
            rows
        }
        Err(error) => {
            warnings.push(format!("Work item search failed: {error}"));
            Vec::new()
        }
    };
    let mut pull_requests = match pr {
        Ok((rows, notices)) => {
            if kind != Some(SearchKind::WorkItems) {
                success += 1;
            }
            warnings.extend(notices);
            rows
        }
        Err(error) => {
            warnings.push(format!("PR search failed: {error}"));
            Vec::new()
        }
    };
    if success == 0 {
        return Err(crate::error::AppError::AzureDevOps(warnings.join("; ")));
    }
    work_items.sort_by(|a, b| {
        (b.id.to_string() == query)
            .cmp(&(a.id.to_string() == query))
            .then_with(|| {
                compare_timestamps_desc(b.changed_date.as_deref(), a.changed_date.as_deref())
            })
    });
    pull_requests.sort_by(|a, b| {
        (b.pull_request_id.to_string() == query)
            .cmp(&(a.pull_request_id.to_string() == query))
            .then_with(|| compare_timestamps_desc(Some(&b.creation_date), Some(&a.creation_date)))
    });
    let totals = SearchAllTotals {
        work_items: work_items.len(),
        pull_requests: pull_requests.len(),
    };
    work_items.truncate(limit);
    pull_requests.truncate(limit);
    Ok(SearchAllResult {
        work_items,
        pull_requests,
        totals,
        warnings,
    })
}

#[cfg(test)]
mod tests;
