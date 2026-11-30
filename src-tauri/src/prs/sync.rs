use std::collections::HashMap;

use azdo_client::{AdoClient, TeamProject};
use chrono::{DateTime, FixedOffset, Utc};
use tokio::task::JoinSet;

use super::*;
use crate::db::{AppDatabase, CachedPr, CachedReviewPr, Organization, PrReviewerCount};
use crate::error::{AppError, Result};
use crate::shared_cache::SharedReviewer;
use crate::sync::{PrSyncMode, SyncBudget};

use super::group_reviews::{carry_forward_reviews, group_review_prs, member_group_ids};
use super::group_reviews_capped::fetch_capped_group_reviews;
use super::sync_ci::enrich_review_ci_status;

// ── Cache sync ────────────────────────────────────────────────────────────────

pub(crate) struct SyncPrsResult {
    pub(crate) warning: Option<String>,
}

pub(crate) struct PrProjectFetch {
    pub(crate) project_id: String,
    pub(crate) label: String,
    pub(crate) result: Result<Vec<CachedPr>>,
    /// The live query returned `PROJECT_PR_SYNC_TOP` PRs, so the snapshot may be
    /// truncated and must not be used to delete the project's cached rows.
    pub(crate) capped: bool,
    /// Oldest entry of the project-wide fetch before adding authored PRs.
    pub(crate) window_oldest: Option<DateTime<FixedOffset>>,
    /// Reviewer entries of the fetched PRs (live or from the shared cache).
    pub(crate) reviewers: Vec<SharedReviewer>,
}

pub(super) struct CappedPrProject {
    pub(super) id: String,
    label: String,
    pub(super) window_oldest: Option<DateTime<FixedOffset>>,
}

pub(crate) async fn sync_prs_for_org(
    db: &AppDatabase,
    client: &AdoClient,
    org: &Organization,
    projects: &[TeamProject],
    budget: &SyncBudget,
    mode: PrSyncMode,
) -> Result<()> {
    let scope = format!("prs:{}", org.id);
    let error_count = db.get_sync_state(&scope)?.map_or(0, |s| s.error_count);

    match do_sync_prs(db, client, org, projects, budget, mode).await {
        Ok(result) => {
            let now = Utc::now().to_rfc3339();
            db.update_sync_state(
                &scope,
                &org.id,
                Some(&now),
                0,
                None,
                result.warning.as_deref(),
            )?;
            tracing::info!(org = %org.name, "PR sync completed");
            Ok(())
        }
        Err(e) => {
            if let Err(db_err) = db.update_sync_state(
                &scope,
                &org.id,
                None,
                error_count + 1,
                Some(&e.to_string()),
                None,
            ) {
                tracing::warn!(error = ?db_err, "failed to persist sync error state");
            }
            Err(e)
        }
    }
}

/// Approvals and reviewer total of each PR, for My Pull Requests.
pub(super) fn reviewer_counts(
    prs: &[CachedPr],
    reviewers: &[SharedReviewer],
) -> Vec<PrReviewerCount> {
    let mut by_pr: std::collections::HashMap<(&str, i64), (i64, i64)> =
        std::collections::HashMap::new();
    for reviewer in reviewers {
        let tally = by_pr
            .entry((reviewer.repository_id.as_str(), reviewer.pull_request_id))
            .or_default();
        tally.0 += i64::from(reviewer.vote == 10);
        tally.1 += 1;
    }
    prs.iter()
        .map(|pr| {
            let (approvals, reviewer_count) = by_pr
                .get(&(pr.repository_id.as_str(), pr.pull_request_id))
                .copied()
                .unwrap_or_default();
            PrReviewerCount {
                repository_id: pr.repository_id.clone(),
                pull_request_id: pr.pull_request_id,
                approvals,
                reviewer_count,
            }
        })
        .collect()
}

#[derive(Default)]
struct ActivePrsFetch {
    cached_prs: Vec<CachedPr>,
    synced_project_ids: Vec<String>,
    /// Projects whose result hit the query cap; their rows are merged, not replaced.
    capped: Vec<CappedPrProject>,
    refreshed_creator_projects: Vec<String>,
    creator_failures: Vec<String>,
    skipped: Vec<String>,
    last_skip_error: Option<AppError>,
    reviewers: Vec<SharedReviewer>,
}

struct ReviewPrsFetch {
    cached_reviews: Vec<CachedReviewPr>,
    failed_projects: Vec<String>,
    synced_project_ids: Vec<String>,
}

pub(crate) async fn do_sync_prs(
    db: &AppDatabase,
    client: &AdoClient,
    org: &Organization,
    projects: &[TeamProject],
    budget: &SyncBudget,
    mode: PrSyncMode,
) -> Result<SyncPrsResult> {
    // Run the active-PR and review-PR passes concurrently; both fan out over the
    // same projects but issue independent queries, all bounded by the shared
    // budget. The review pass is only meaningful when the signed-in user is known.
    let review_user = org.authenticated_user_id.clone();
    // Reviews requested from a group the user belongs to are found in the active
    // PR list, which needs live reviewer data, so the shared-cache shortcut is
    // skipped whenever the user has groups.
    let groups = match review_user.as_deref() {
        Some(user_id) => Some(member_group_ids(db, client, org, user_id).await),
        None => None,
    };
    let (active, review) = tokio::join!(
        fetch_all_active_prs(
            client,
            org,
            projects,
            budget,
            mode != PrSyncMode::Normal
                || groups.as_ref().is_some_and(|groups| !groups.ids.is_empty())
        ),
        async {
            match review_user.as_deref() {
                Some(user_id) => {
                    Some(fetch_all_review_prs(client, org, projects, user_id, budget).await)
                }
                None => None,
            }
        }
    );
    let active = active?;
    // A rebuild (Settings > Sync health) replaces capped projects as well.
    // Keep their ids separate: the rebuild does not make the fetched window complete.
    let rebuild = mode == PrSyncMode::Rebuild;

    // If nothing synced and we have a real error, surface it instead of
    // recording a spurious success.
    if active.synced_project_ids.is_empty() && active.capped.is_empty() {
        if let Some(e) = active.last_skip_error {
            return Err(e);
        }
    }

    let synced_ids: Vec<&str> = active
        .synced_project_ids
        .iter()
        .map(String::as_str)
        .chain(
            active
                .capped
                .iter()
                .filter(|_| rebuild)
                .map(|p| p.id.as_str()),
        )
        .collect();
    db.replace_pull_request_snapshot(
        &org.id,
        &synced_ids,
        review_user.as_deref(),
        &active.refreshed_creator_projects,
        &active.cached_prs,
    )?;
    if !rebuild {
        super::sync_verify::prune_capped(
            db,
            client,
            org,
            &active.capped,
            &active.cached_prs,
            budget,
        )
        .await;
    }
    db.save_pr_reviewer_counts(
        &org.id,
        &reviewer_counts(&active.cached_prs, &active.reviewers),
    )?;

    let mut warning_parts: Vec<String> = Vec::new();
    warning_parts.extend(groups.as_ref().and_then(|groups| groups.warning.clone()));
    if !active.skipped.is_empty() {
        warning_parts.push(format!(
            "{} project(s) skipped due to PR sync errors: {}.",
            active.skipped.len(),
            active.skipped.join(", ")
        ));
    }
    if !active.capped.is_empty() {
        let cache_action = if rebuild { "discarded" } else { "kept" };
        warning_parts.push(format!(
            "{} project(s) have {PROJECT_PR_SYNC_TOP} or more active PRs; previously cached PRs absent from the fetched results were {cache_action}: {}.",
            active.capped.len(),
            active.capped.iter().map(|p| p.label.as_str()).collect::<Vec<_>>().join(", ")
        ));
    }

    if !active.creator_failures.is_empty() {
        warning_parts.push(format!(
            "My Pull Requests may be incomplete for: {}.",
            active.creator_failures.join(", ")
        ));
    }

    match review {
        // The active list is already written above, so a failed review query is
        // reported as a warning (previous review rows are kept) instead of
        // failing the whole pass and counting a refreshed cache as an error.
        Some(Err(e)) => {
            tracing::warn!(org = %org.name, error = ?e, "sync: review PR sync failed");
            warning_parts.push(format!(
                "My Reviews was not refreshed; previous rows were kept: {e}."
            ));
        }
        Some(Ok(mut review)) => {
            let mut synced = std::mem::take(&mut review.synced_project_ids);
            let groups = groups.as_ref().expect("review pass implies a known user");
            let review_synced: std::collections::HashSet<String> = synced.iter().cloned().collect();
            if !groups.ids.is_empty() {
                // Group reviews come from the active list, so a project is only
                // replaced when that list was complete for it too; otherwise its
                // previous rows (including group reviews) are kept.
                synced.retain(|id| active.synced_project_ids.contains(id));
                let extra = group_review_prs(
                    &active.cached_prs,
                    &active.reviewers,
                    &groups.ids,
                    &review.cached_reviews,
                    review_user.as_deref().unwrap_or_default(),
                );
                review.cached_reviews.extend(
                    extra
                        .into_iter()
                        .filter(|pr| synced.contains(&pr.project_id)),
                );
                // The active list is truncated in a capped project, so its group
                // reviews are queried per group instead.
                let capped_projects: Vec<TeamProject> = projects
                    .iter()
                    .filter(|p| active.capped.iter().any(|capped| capped.id == p.id))
                    .cloned()
                    .collect();
                if !capped_projects.is_empty() {
                    let capped = match fetch_capped_group_reviews(
                        client,
                        org,
                        &capped_projects,
                        &groups.ids,
                        review_user.as_deref().unwrap_or_default(),
                        budget,
                    )
                    .await
                    {
                        Ok(capped) => Some(capped),
                        Err(e) => {
                            tracing::warn!(org = %org.name, error = ?e, "sync: capped group review query failed");
                            warning_parts.push(format!(
                                "Group/team reviews of capped project(s) were not refreshed: {e}."
                            ));
                            None
                        }
                    };
                    if let Some(capped) = capped {
                        // A project whose direct review query failed was not marked
                        // synced above and must keep its previous rows.
                        let direct_ok = &review_synced;
                        let known: std::collections::HashSet<(String, i64)> = review
                            .cached_reviews
                            .iter()
                            .map(|pr| (pr.repository_id.clone(), pr.pull_request_id))
                            .collect();
                        review
                            .cached_reviews
                            .extend(capped.reviews.into_iter().filter(|pr| {
                                !known.contains(&(pr.repository_id.clone(), pr.pull_request_id))
                            }));
                        synced.extend(
                            capped
                                .synced_project_ids
                                .into_iter()
                                .filter(|id| direct_ok.contains(id)),
                        );
                        if !capped.failed_projects.is_empty() {
                            warning_parts.push(format!(
                                "Group/team reviews were not refreshed for project(s) whose query failed: {}.",
                                capped.failed_projects.join(", ")
                            ));
                        }
                    } else {
                        // The truncated active list lacks their group reviews, so
                        // keep the previous rows of those projects.
                        synced.retain(|id| !capped_projects.iter().any(|p| &p.id == id));
                    }
                }
            }
            // Without any group membership result, group reviews cannot be told
            // apart from stale rows, so keep previous rows the direct query did not
            // return; they neither vanish for a pass nor re-notify as new requests
            // when the lookup recovers.
            if !groups.known && !rebuild {
                let unknown: HashMap<String, Option<String>> =
                    synced.iter().map(|id| (id.clone(), None)).collect();
                let previous = db.list_review_pull_requests(&org.id)?;
                let mut carried =
                    carry_forward_reviews(previous, &review.cached_reviews, &synced, &unknown);
                // Where the active list is complete, a carried row missing from
                // it was completed or abandoned; keeping it would list the PR
                // for as long as the group lookup keeps failing.
                let active_keys: std::collections::HashSet<(&str, i64)> = active
                    .cached_prs
                    .iter()
                    .map(|pr| (pr.repository_id.as_str(), pr.pull_request_id))
                    .collect();
                carried.retain(|pr| {
                    !active.synced_project_ids.contains(&pr.project_id)
                        || active_keys.contains(&(pr.repository_id.as_str(), pr.pull_request_id))
                });
                review.cached_reviews.extend(carried);
            }
            if !review.failed_projects.is_empty() {
                // Only the failed projects keep their previous rows; every other
                // project is refreshed so one flaky project cannot freeze the list.
                warning_parts.push(format!(
                    "Review PRs were not refreshed for project(s) whose query failed: {}.",
                    review.failed_projects.join(", ")
                ));
            }
            enrich_review_ci_status(client, &mut review.cached_reviews, budget).await;
            let synced_ids: Vec<&str> = synced.iter().map(String::as_str).collect();
            db.replace_review_pull_requests_for_projects(
                &org.id,
                &synced_ids,
                &review.cached_reviews,
            )?;
        }
        None => {
            // Without an authenticated user id we cannot compute "my reviews".
            // Clearing the cache avoids freezing a stale list after a re-auth that
            // dropped the user id; the grid then shows empty rather than wrong.
            db.replace_review_pull_requests(&org.id, &[])?;
            warning_parts.push(
                "My Reviews could not be refreshed because the signed-in user is unknown; \
                 re-authenticate the organization to restore it."
                    .to_string(),
            );
        }
    }

    let warning = if warning_parts.is_empty() {
        None
    } else {
        Some(warning_parts.join(" "))
    };
    Ok(SyncPrsResult { warning })
}

/// Fans out the active-PR query across all projects, bounded by the shared
/// budget. A per-project error preserves that project's cached rows.
async fn fetch_all_active_prs(
    client: &AdoClient,
    org: &Organization,
    projects: &[TeamProject],
    budget: &SyncBudget,
    force_refresh: bool,
) -> Result<ActivePrsFetch> {
    let mut tasks = JoinSet::new();
    for project in projects {
        let client = client.clone();
        let org = org.clone();
        let project = project.clone();
        let budget = budget.clone();
        tasks.spawn(async move {
            let _permit = budget.acquire_owned().await;
            super::sync_fetch::fetch_active_with_authored(client, org, project, force_refresh).await
        });
    }

    let mut out = ActivePrsFetch::default();
    while let Some(joined) = tasks.join_next().await {
        let (fetch, authored) =
            joined.map_err(|e| AppError::AzureDevOps(format!("PR sync task failed: {e}")))?;
        match fetch.result {
            Ok(prs) => {
                match authored {
                    Ok(true) => out
                        .refreshed_creator_projects
                        .push(fetch.project_id.clone()),
                    Err(error) => {
                        tracing::warn!(project = %fetch.label, %error, "authored PR sync failed");
                        out.creator_failures.push(fetch.label.clone());
                    }
                    Ok(false) => {}
                }
                if fetch.capped {
                    out.capped.push(CappedPrProject {
                        id: fetch.project_id,
                        label: fetch.label,
                        window_oldest: fetch.window_oldest,
                    });
                } else {
                    out.synced_project_ids.push(fetch.project_id);
                }
                out.cached_prs.extend(prs);
                out.reviewers.extend(fetch.reviewers);
            }
            Err(e) => {
                tracing::warn!(
                    org = %org.name,
                    project = %fetch.label,
                    error = %e,
                    "PR sync failed for project, preserving cached data"
                );
                out.skipped.push(fetch.label);
                out.last_skip_error = Some(e);
            }
        }
    }
    Ok(out)
}

/// Fans out the review-PR query (PRs where the user is a reviewer) across all
/// projects, bounded by the shared budget.
async fn fetch_all_review_prs(
    client: &AdoClient,
    org: &Organization,
    projects: &[TeamProject],
    user_id: &str,
    budget: &SyncBudget,
) -> Result<ReviewPrsFetch> {
    let mut tasks: JoinSet<(String, String, Result<Vec<CachedReviewPr>>)> = JoinSet::new();
    for project in projects {
        let client = client.clone();
        let org = org.clone();
        let project = project.clone();
        let user_id = user_id.to_string();
        let budget = budget.clone();
        tasks.spawn(async move {
            let _permit = budget.acquire_owned().await;
            let project_id = project.id.clone();
            let (name, result) = fetch_review_prs_for_project(client, org, project, user_id).await;
            (name, project_id, result)
        });
    }

    let mut cached_reviews: Vec<CachedReviewPr> = Vec::new();
    let mut failed_projects: Vec<String> = Vec::new();
    let mut synced_project_ids: Vec<String> = Vec::new();
    while let Some(joined) = tasks.join_next().await {
        let (project_name, project_id, result) = joined
            .map_err(|e| AppError::AzureDevOps(format!("review PR sync task failed: {e}")))?;
        let succeeded = result.is_ok();
        collect_review_fetch(
            org,
            project_name,
            result,
            &mut cached_reviews,
            &mut failed_projects,
        );
        if succeeded {
            synced_project_ids.push(project_id);
        }
    }
    Ok(ReviewPrsFetch {
        cached_reviews,
        failed_projects,
        synced_project_ids,
    })
}
