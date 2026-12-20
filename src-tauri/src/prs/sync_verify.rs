//! Self-repair of the active-PR cache in projects whose active list hit
//! `PROJECT_PR_SYNC_TOP`. Their rows outside the fetched window are kept by a
//! normal sync, so a PR completed upstream would stay listed forever. Each
//! pass drops the ones that are provably closed and checks a few of the rest.

use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, OnceLock};

use azdo_client::AdoClient;
use chrono::{DateTime, FixedOffset};
use tokio::task::JoinSet;

use super::util::is_ado_not_found;
use crate::db::{AppDatabase, CachedPr, CachedPrKey, Organization};
use crate::error::Result;
use crate::sync::SyncBudget;

/// Rows checked one by one per capped project and pass.
pub(crate) const VERIFY_LIMIT: usize = 30;

pub(super) struct CappedPrProject {
    pub(super) id: String,
    pub(super) label: String,
    pub(super) window_oldest: Option<DateTime<FixedOffset>>,
}

fn verification_offset(org_id: &str, project_id: &str, candidates: usize) -> usize {
    if candidates <= VERIFY_LIMIT {
        return 0;
    }
    // Advance the offset only for the project being checked. A shared counter
    // can select the same rows on every pass when organizations alternate.
    type Offsets = HashMap<(String, String), usize>;
    static OFFSETS: OnceLock<Mutex<Offsets>> = OnceLock::new();
    let mut offsets = OFFSETS
        .get_or_init(Mutex::default)
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let next = offsets
        .entry((org_id.into(), project_id.into()))
        .or_default();
    let offset = *next % candidates;
    *next = (offset + VERIFY_LIMIT) % candidates;
    offset
}

fn parse(date: &str) -> Option<DateTime<FixedOffset>> {
    DateTime::parse_from_rfc3339(date).ok()
}

pub(super) fn oldest_creation(window: &[CachedPr]) -> Option<DateTime<FixedOffset>> {
    window
        .iter()
        .filter_map(|pr| parse(&pr.creation_date))
        .min()
}

/// Drops cached PRs of capped projects that are no longer active and
/// returns the counts of dropped PRs and finished Inbox items. A cached row
/// outside the window that is newer than its oldest PR is closed (the list is
/// newest first); older rows are checked individually, `VERIFY_LIMIT` per
/// project and pass. A failed check keeps the row.
async fn prune_closed_in_capped(
    db: &AppDatabase,
    client: &AdoClient,
    org: &Organization,
    capped_projects: &[CappedPrProject],
    fetched: &[CachedPr],
    budget: &SyncBudget,
) -> Result<(usize, usize)> {
    let mut closed: Vec<CachedPrKey> = Vec::new();
    let mut to_check: Vec<(String, CachedPrKey)> = Vec::new();
    for project in capped_projects {
        let returned: HashSet<(&str, i64)> = fetched
            .iter()
            .filter(|pr| pr.project_id == project.id)
            .map(|pr| (pr.repository_id.as_str(), pr.pull_request_id))
            .collect();
        let mut older = Vec::new();
        for row in db.list_cached_pr_keys(&org.id, &project.id)? {
            if returned.contains(&(row.repository_id.as_str(), row.pull_request_id)) {
                continue;
            }
            match (project.window_oldest, parse(&row.creation_date)) {
                (Some(oldest), Some(created)) if created > oldest => closed.push(row),
                _ => older.push(row),
            }
        }
        if older.is_empty() {
            continue;
        }
        let offset = verification_offset(&org.id, &project.id, older.len());
        older.rotate_left(offset);
        to_check.extend(
            older
                .into_iter()
                .take(VERIFY_LIMIT)
                .map(|row| (project.id.clone(), row)),
        );
    }

    let mut tasks = JoinSet::new();
    for (project_id, row) in to_check {
        let (client, budget) = (client.clone(), budget.clone());
        tasks.spawn(async move {
            let _permit = budget.acquire_owned().await;
            let still_active = match client
                .get_pull_request_detail(&project_id, &row.repository_id, row.pull_request_id)
                .await
            {
                Ok(detail) => detail.status.as_deref().is_none_or(|s| s == "active"),
                Err(error) if is_ado_not_found(&error) => false,
                Err(error) => {
                    tracing::warn!(pr = row.pull_request_id, %error, "failed to check a cached PR");
                    true
                }
            };
            (!still_active).then_some(row)
        });
    }
    while let Some(joined) = tasks.join_next().await {
        closed.extend(joined.ok().flatten());
    }

    let mut finished_inbox_items = 0;
    for row in &closed {
        finished_inbox_items +=
            db.forget_closed_pull_request(&org.id, &row.repository_id, row.pull_request_id)?;
    }
    Ok((closed.len(), finished_inbox_items))
}

/// [`prune_closed_in_capped`] for the sync pass; a failure only logs, since
/// the rows it would drop are rechecked on the next pass.
pub(super) async fn prune_capped(
    db: &AppDatabase,
    client: &AdoClient,
    org: &Organization,
    capped_projects: &[CappedPrProject],
    fetched: &[CachedPr],
    budget: &SyncBudget,
) -> usize {
    if capped_projects.is_empty() {
        return 0;
    }
    match prune_closed_in_capped(db, client, org, capped_projects, fetched, budget).await {
        Ok((0, _)) => 0,
        Ok((count, finished_inbox_items)) => {
            tracing::info!(org = %org.name, count, "sync: dropped closed PRs of capped projects");
            finished_inbox_items
        }
        Err(error) => {
            tracing::warn!(org = %org.name, ?error, "sync: pruning closed capped PRs failed");
            0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alternating_organizations_each_check_both_halves() {
        let count = VERIFY_LIMIT * 2;
        let first_a = verification_offset("org-a", "project", count);
        let first_b = verification_offset("org-b", "project", count);
        let second_a = verification_offset("org-a", "project", count);
        let second_b = verification_offset("org-b", "project", count);
        assert_eq!(second_a, (first_a + VERIFY_LIMIT) % count);
        assert_eq!(second_b, (first_b + VERIFY_LIMIT) % count);
    }
}
