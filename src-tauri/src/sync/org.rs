use std::collections::HashSet;
use std::sync::Arc;

use azdo_client::TeamProject;
use tauri::{AppHandle, Emitter};

use crate::agent_notes::NoteTarget;
use crate::auth::client_for_organization;
use crate::auto_agent::Assignments;
use crate::db::{AppSettings, Organization, ReplyReminderKind};
use crate::prs::sync_prs_for_org;
use crate::secrets::SecretStore;
use crate::snooze::SnoozeService;
use crate::work_items::sync_work_items_for_org;

use super::*;

/// Whether a sync of `kind` (`prs` / `work_items`) has completed for the
/// organization before this pass. Assignment baselines key off this rather than
/// an empty snapshot, because "nothing waiting yet" is also an empty snapshot.
fn has_completed_sync(db: &AppDatabase, kind: &str, org_id: &str) -> bool {
    db.get_sync_state(&format!("{kind}:{org_id}"))
        .ok()
        .flatten()
        .is_some_and(|state| state.last_synced_at.is_some())
}

/// Syncs one organization. Fetches the project list once (shared across the
/// sync kinds) and runs the PR and work-item passes concurrently.
#[allow(clippy::too_many_arguments)]
pub(super) async fn sync_org(
    db: AppDatabase,
    secrets: SecretStore,
    handle: AppHandle,
    org: Organization,
    scope: SyncScope,
    pr_sync_mode: PrSyncMode,
    settings: Arc<AppSettings>,
    budget: SyncBudget,
    now: String,
) -> SyncPassOutcome {
    let mut outcome = SyncPassOutcome::default();
    let client = match client_for_organization(&org, &secrets) {
        Ok(c) => c,
        Err(e) => {
            tracing::error!(org = %org.name, error = ?e, "sync: failed to create client");
            outcome.record_failure();
            return outcome;
        }
    };
    let started = std::time::Instant::now();
    // One project listing feeds PRs and work items, instead of each
    // sync kind issuing its own identical request.
    let projects = match client.list_projects().await {
        Ok(projects) => projects,
        Err(e) => {
            tracing::error!(
                org = %org.name,
                error = ?e,
                requests = client.request_count(),
                elapsed_ms = started.elapsed().as_millis(),
                "sync: failed to list projects"
            );
            outcome.record_failure();
            return outcome;
        }
    };
    let snooze = SnoozeService::new(db.clone());

    let mut pr_assignments = Assignments::new();
    let mut wi_assignments = Assignments::new();
    let (pr_outcome, wi_outcome) = tokio::join!(
        sync_org_prs(
            &db,
            &client,
            &handle,
            &org,
            scope,
            pr_sync_mode,
            &settings,
            &snooze,
            &budget,
            &now,
            &projects,
            &mut pr_assignments,
        ),
        sync_org_work_items(
            &db,
            &client,
            &handle,
            &org,
            scope,
            &settings,
            &snooze,
            &budget,
            &now,
            &projects,
            &mut wi_assignments,
        ),
    );
    outcome.merge(pr_outcome);
    outcome.merge(wi_outcome);
    pr_assignments.extend(wi_assignments);
    tracing::info!(
        org = %org.name,
        ?scope,
        requests = client.request_count(),
        elapsed_ms = started.elapsed().as_millis(),
        "sync: pass finished"
    );
    crate::auto_agent::start(&db, &settings, &org, pr_assignments);
    outcome
}

#[allow(clippy::too_many_arguments)]
async fn sync_org_prs(
    db: &AppDatabase,
    client: &azdo_client::AdoClient,
    handle: &AppHandle,
    org: &Organization,
    scope: SyncScope,
    pr_sync_mode: PrSyncMode,
    settings: &AppSettings,
    snooze: &SnoozeService,
    budget: &SyncBudget,
    now: &str,
    projects: &[TeamProject],
    assignments: &mut Assignments,
) -> SyncPassOutcome {
    let mut outcome = SyncPassOutcome::default();
    if !matches!(
        scope,
        SyncScope::All | SyncScope::Hot | SyncScope::MyReviews
    ) {
        return outcome;
    }
    let baseline_established = has_completed_sync(db, "prs", &org.id);
    let previous_reviews = db.list_review_pull_requests(&org.id);
    let pr_sync = match sync_prs_for_org(db, client, org, projects, budget, pr_sync_mode).await {
        Ok(result) => result,
        Err(e) => {
            tracing::error!(org = %org.name, error = ?e, "sync: PR sync failed");
            outcome.record_failure();
            return outcome;
        }
    };
    outcome.record_success();
    let current_reviews = db.list_review_pull_requests(&org.id).unwrap_or_default();
    if settings.auto_agent_enabled && baseline_established {
        if let Ok(previous) = &previous_reviews {
            let keys: HashSet<_> = previous
                .iter()
                .map(|pr| (&pr.repository_id, pr.pull_request_id))
                .collect();
            assignments.extend(
                current_reviews
                    .iter()
                    .filter(|pr| !keys.contains(&(&pr.repository_id, pr.pull_request_id)))
                    .map(|pr| {
                        (
                            NoteTarget::PullRequest,
                            pr.repository_id.clone(),
                            pr.pull_request_id,
                        )
                    }),
            );
        }
    }
    let crate::prs::PrThreadScan {
        prs: scanned,
        warning: scan_warning,
    } = crate::prs::fetch_pr_threads(db, client, org, budget).await;
    crate::prs::update_comment_activity(db, org, &scanned);
    // Cached for an hour by the PR sync above, so this is normally no request.
    let groups = match org.authenticated_user_id.as_deref() {
        Some(me) => crate::prs::member_group_ids(db, client, org, me).await.ids,
        None => Default::default(),
    };
    let inbox_update = crate::prs::update_action_inbox(db, org, &scanned, &groups);
    super::inbox::record_inbox_health(db, org, "inbox_prs", scan_warning.as_deref());
    let state_update = super::inbox::retire_condition_items(db, org);
    let review_update = super::inbox_assignments::update_review_requests(
        db,
        org,
        previous_reviews
            .as_deref()
            .ok()
            .filter(|_| baseline_established),
        &current_reviews,
        &pr_sync.complete_project_ids,
    );
    let closed_update =
        crate::prs::finish_inbox_items_of_closed_prs(db, org, &pr_sync.complete_project_ids);
    super::reply_reminders::reconcile(db, handle, org, ReplyReminderKind::PullRequest);
    if inbox_update.changed()
        || state_update.changed()
        || review_update.changed()
        || closed_update.changed()
        || pr_sync.finished_inbox_items > 0
    {
        if let Err(e) = handle.emit("action-inbox:updated", serde_json::json!({})) {
            tracing::warn!(org = %org.name, error = ?e, "sync: failed to emit action inbox update");
        }
    }
    if settings.inbox_insight_enabled {
        let threads = crate::inbox_insight::thread_texts(scanned.iter().flat_map(|pr| {
            pr.threads
                .iter()
                .map(move |thread| (pr.pr.repository_id.as_str(), thread))
        }));
        crate::inbox_insight::start(
            db,
            settings,
            handle,
            &org.id,
            &crate::db::PR_INSIGHT_KINDS,
            threads,
        );
    }
    if let Err(e) = snooze.reconcile_pull_requests(&org.id, now) {
        tracing::warn!(org = %org.name, error = ?e, "sync: PR snooze reconcile failed");
    }
    emit_sync_updated(handle, &org.id, vec![SyncScope::MyReviews]);
    outcome.announced_prs = true;
    outcome
}

#[allow(clippy::too_many_arguments)]
async fn sync_org_work_items(
    db: &AppDatabase,
    client: &azdo_client::AdoClient,
    handle: &AppHandle,
    org: &Organization,
    scope: SyncScope,
    settings: &AppSettings,
    snooze: &SnoozeService,
    budget: &SyncBudget,
    now: &str,
    projects: &[TeamProject],
    assignments: &mut Assignments,
) -> SyncPassOutcome {
    let mut outcome = SyncPassOutcome::default();
    if !matches!(
        scope,
        SyncScope::All | SyncScope::Hot | SyncScope::MyWorkItems
    ) {
        return outcome;
    }
    let baseline_established = has_completed_sync(db, "work_items", &org.id);
    let previous_my_work_items = db.list_my_work_items(&org.id);
    if let Err(error) = &previous_my_work_items {
        tracing::warn!(org = %org.name, ?error, "sync: failed to snapshot work items before sync");
    }
    if let Err(e) = sync_work_items_for_org(db, client, org, projects, budget).await {
        tracing::error!(org = %org.name, error = ?e, "sync: WI sync failed");
        outcome.record_failure();
        return outcome;
    }
    outcome.record_success();
    match db.list_my_work_items(&org.id) {
        Ok(current_my_work_items) => {
            if let Err(e) = snooze
                .reconcile_work_items(&org.id, client, budget, &current_my_work_items, now)
                .await
            {
                tracing::warn!(org = %org.name, error = ?e, "sync: WI snooze reconcile failed");
            }
            emit_sync_updated(handle, &org.id, vec![SyncScope::MyWorkItems]);
            outcome.announced_work_items = true;
            if settings.auto_agent_enabled && baseline_established {
                if let Ok(previous) = &previous_my_work_items {
                    let ids: HashSet<_> = previous.iter().map(|wi| wi.id).collect();
                    assignments.extend(
                        current_my_work_items
                            .iter()
                            .filter(|wi| !ids.contains(&wi.id))
                            .map(|wi| (NoteTarget::WorkItem, wi.project_id.clone(), wi.id)),
                    );
                }
            }
            let (inbox_update, scan_warning) =
                super::wi_mentions::update_work_item_mentions(db, client, org, projects, budget)
                    .await;
            super::inbox::record_inbox_health(db, org, "inbox_wi", scan_warning.as_deref());
            let closed_update =
                super::wi_mentions::finish_closed_work_item_mentions(db, client, org, budget).await;
            let assigned_update = super::inbox_assignments::update_assigned_work_items(
                db,
                client,
                org,
                budget,
                previous_my_work_items
                    .as_deref()
                    .ok()
                    .filter(|_| baseline_established),
                &current_my_work_items,
            )
            .await;
            super::reply_reminders::reconcile(db, handle, org, ReplyReminderKind::WorkItem);
            if inbox_update.changed() || closed_update.changed() || assigned_update.changed() {
                if let Err(e) = handle.emit("action-inbox:updated", serde_json::json!({})) {
                    tracing::warn!(org = %org.name, error = ?e, "sync: failed to emit action inbox update");
                }
            }
            crate::inbox_insight::start(
                db,
                settings,
                handle,
                &org.id,
                &crate::db::WI_INSIGHT_KINDS,
                Default::default(),
            );
        }
        Err(e) => {
            tracing::warn!(org = %org.name, error = ?e, "sync: failed to snapshot work items after sync");
        }
    }
    outcome
}

fn emit_sync_updated(handle: &AppHandle, org_id: &str, scopes: Vec<SyncScope>) {
    if let Err(e) = handle.emit(
        "sync:updated",
        SyncUpdatedEvent {
            org_id: org_id.to_string(),
            scopes,
        },
    ) {
        tracing::warn!(error = ?e, "failed to emit sync:updated");
    }
}
