use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Emitter};
use tokio::sync::{mpsc, Semaphore};
use tokio::task::JoinSet;
use tokio::time::{interval_at, Instant, MissedTickBehavior};

use crate::db::AppSettings;

use super::notifications::sync_failed_notification_record;
use super::org::sync_org;
use super::*;

impl SyncRunner {
    pub fn new(db: AppDatabase, secrets: SecretStore) -> Self {
        Self {
            db,
            secrets,
            concurrency: Arc::new(Semaphore::new(GLOBAL_SYNC_CONCURRENCY)),
        }
    }

    // bounded(1) keeps manual sync requests ordered without letting the queue grow.
    pub fn channel() -> (mpsc::Sender<SyncTrigger>, mpsc::Receiver<SyncTrigger>) {
        mpsc::channel(1)
    }

    pub async fn run(self, handle: AppHandle, mut trigger_rx: mpsc::Receiver<SyncTrigger>) {
        let mut interval = interval_at(Instant::now(), Duration::from_secs(BASE_INTERVAL_SECS));
        // A sync pass can outlast the interval; don't burst-fire missed ticks.
        interval.set_missed_tick_behavior(MissedTickBehavior::Delay);
        // Consecutive automatic-pass failures. Manual triggers run immediately
        // regardless, but their outcome still feeds the backoff so the timer
        // recovers as soon as connectivity returns.
        let mut consecutive_failures: u32 = 0;
        // Suppress repeat notifications within a single failure streak.
        let mut failure_notified = false;
        // Consecutive passes in which any part failed, even if another part
        // succeeded. Drives the notification only; backoff still needs a pass
        // with no success so a healthy part keeps its normal cadence.
        let mut failing_streak: u32 = 0;
        loop {
            let mut waiters = Vec::new();
            tokio::select! {
                _ = interval.tick() => {},
                Some(trigger) = trigger_rx.recv() => {
                    waiters.push(trigger);
                    while let Ok(trigger) = trigger_rx.try_recv() {
                        waiters.push(trigger);
                    }
                }
            }
            let scope = combined_scope(&waiters);
            let outcome = self.sync_once(&handle, scope, &waiters).await;
            if outcome.is_failure() {
                consecutive_failures = consecutive_failures.saturating_add(1);
                let retry_in = backoff_secs(consecutive_failures);
                // Reset the periodic timer so the next automatic tick honors the
                // backed-off delay instead of firing again in BASE_INTERVAL.
                interval = interval_at(
                    Instant::now() + Duration::from_secs(retry_in),
                    Duration::from_secs(retry_in),
                );
                interval.set_missed_tick_behavior(MissedTickBehavior::Delay);
            } else if outcome.succeeded && consecutive_failures > 0 {
                // Recovered: drop back to the base cadence.
                consecutive_failures = 0;
                interval = interval_at(
                    Instant::now() + Duration::from_secs(BASE_INTERVAL_SECS),
                    Duration::from_secs(BASE_INTERVAL_SECS),
                );
                interval.set_missed_tick_behavior(MissedTickBehavior::Delay);
            }
            if outcome.failed {
                failing_streak = failing_streak.saturating_add(1);
                if failing_streak >= FAILURE_NOTIFY_THRESHOLD && !failure_notified {
                    failure_notified = true;
                    let event = SyncFailedEvent {
                        consecutive_failures: failing_streak,
                        retry_in_secs: backoff_secs(consecutive_failures),
                        last_error: self.latest_sync_error(),
                    };
                    let record = sync_failed_notification_record(&event);
                    if let Err(e) = self.db.insert_notifications(&[record]) {
                        tracing::warn!(error = ?e, "sync: failed to record sync-failed notification");
                    } else if let Err(e) =
                        handle.emit("notifications:inbox-updated", serde_json::json!({}))
                    {
                        tracing::warn!(error = ?e, "sync: failed to emit notification inbox update");
                    }
                    if let Err(e) = handle.emit("notifications:sync-failed", event) {
                        tracing::warn!(error = ?e, "sync: failed to emit sync-failed event");
                    }
                }
            } else if outcome.succeeded {
                // A pass with no failure at all re-arms the notification.
                failing_streak = 0;
                failure_notified = false;
            }
            if matches!(scope, SyncScope::All) {
                if let Err(e) = handle.emit(
                    "sync:updated",
                    SyncUpdatedEvent {
                        org_id: "*".to_string(),
                        scopes: outcome.unannounced_scopes(),
                    },
                ) {
                    tracing::warn!(error = ?e, "failed to emit sync:updated");
                }
            }
            for trigger in waiters {
                let _ = trigger.done.send(());
            }
        }
    }

    /// Reads a persisted sync error so the failure notification can carry a
    /// human-readable reason.
    ///
    /// `list_sync_states()` is ordered by `(org_id, scope)`, not by time, so
    /// taking the first failing row reported whichever scope sorted first
    /// alphabetically — often a stale error from an unrelated scope rather than
    /// the one currently failing. There is no per-row error timestamp to sort
    /// on (`last_synced_at` only advances on success), so pick the scope with
    /// the most consecutive failures, which is the one the notification is
    /// actually about. On a tie the first row in `(org_id, scope)` order wins,
    /// keeping the choice deterministic.
    fn latest_sync_error(&self) -> Option<String> {
        self.db
            .list_sync_states()
            .ok()?
            .into_iter()
            .filter(|state| state.error_count > 0 && state.last_error.is_some())
            .reduce(|best, state| {
                if state.error_count > best.error_count {
                    state
                } else {
                    best
                }
            })
            .and_then(|state| state.last_error)
    }

    async fn sync_once(
        &self,
        handle: &AppHandle,
        scope: SyncScope,
        triggers: &[SyncTrigger],
    ) -> SyncPassOutcome {
        let settings = Arc::new(match self.db.get_app_settings() {
            Ok(settings) => settings,
            Err(e) => {
                tracing::warn!(error = ?e, "sync: failed to load notification settings");
                AppSettings::default()
            }
        });

        // The app points at one active connection at a time, so sync only that
        // one. GitHub connections are served on-demand (no local cache), so they
        // are skipped entirely — only Azure DevOps populates the sync cache.
        let active = match self.db.resolve_organization(None) {
            Ok(org) => org,
            // No connection configured yet: nothing to sync, not a failure.
            Err(crate::error::AppError::InvalidInput(_)) => return SyncPassOutcome::default(),
            // Anything else (e.g. a database error) is a real failure; don't
            // let it pass as "nothing to sync".
            Err(e) => {
                tracing::error!(error = ?e, "sync: failed to resolve active organization");
                let mut outcome = SyncPassOutcome::default();
                outcome.record_failure();
                return outcome;
            }
        };
        if active.provider_kind != "azdo" {
            return SyncPassOutcome::default();
        }
        let pr_sync_mode = pr_sync_mode(triggers, &active.id);
        let orgs = vec![active];
        let now = chrono::Utc::now().to_rfc3339();

        // The active org's PR and work-item passes run concurrently. The
        // shared budget caps total in-flight requests.
        let mut tasks: JoinSet<SyncPassOutcome> = JoinSet::new();
        for org in orgs {
            tasks.spawn(sync_org(
                self.db.clone(),
                self.secrets.clone(),
                handle.clone(),
                org,
                scope,
                pr_sync_mode,
                settings.clone(),
                self.concurrency.clone(),
                now.clone(),
            ));
        }

        let mut outcome = SyncPassOutcome::default();
        while let Some(joined) = tasks.join_next().await {
            match joined {
                Ok(org_outcome) => outcome.merge(org_outcome),
                Err(e) => {
                    tracing::error!(error = %e, "sync: organization sync task failed");
                    outcome.record_failure();
                }
            }
        }
        outcome
    }
}

fn pr_sync_mode(triggers: &[SyncTrigger], org_id: &str) -> PrSyncMode {
    if triggers
        .iter()
        .any(|trigger| trigger.rebuild_prs_for.as_deref() == Some(org_id))
    {
        PrSyncMode::Rebuild
    } else if triggers.iter().any(|trigger| trigger.force) {
        PrSyncMode::Refresh
    } else {
        PrSyncMode::Normal
    }
}

fn combined_scope(triggers: &[SyncTrigger]) -> SyncScope {
    if triggers.is_empty()
        || triggers
            .iter()
            .any(|trigger| trigger.scope == SyncScope::All)
    {
        return SyncScope::All;
    }
    let first = triggers[0].scope;
    if triggers.iter().all(|trigger| trigger.scope == first) {
        return first;
    }
    if triggers.len() > 1 {
        return SyncScope::All;
    }
    first
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rebuild_is_limited_to_its_organization_and_triggered_pass() {
        let (done, _) = tokio::sync::oneshot::channel();
        let triggers = [SyncTrigger {
            scope: SyncScope::MyReviews,
            force: false,
            rebuild_prs_for: Some("org-a".into()),
            done,
        }];
        assert_eq!(pr_sync_mode(&triggers, "org-a"), PrSyncMode::Rebuild);
        assert_eq!(pr_sync_mode(&triggers, "org-b"), PrSyncMode::Normal);
        assert_eq!(pr_sync_mode(&[], "org-a"), PrSyncMode::Normal);
    }
}
