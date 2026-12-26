//! Edits made in the app, remembered briefly in memory. A sync that was already
//! fetching when an edit was saved holds the old state; without this it would
//! write that state back and the edit would seem undone until the next sync.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use super::{AppDatabase, CachedWorkItem};

/// Longer than any sync pass takes.
const KEEP: Duration = Duration::from_secs(60 * 60);

#[derive(Debug, Clone)]
pub(crate) enum LocalEdit {
    WorkItem(Box<CachedWorkItem>),
    PrVote {
        repository_id: String,
        pull_request_id: i64,
        vote: i32,
        vote_label: String,
    },
    PrClosed {
        repository_id: String,
        pull_request_id: i64,
    },
}

#[derive(Debug)]
struct Entry {
    at: Instant,
    org_id: String,
    edit: LocalEdit,
}

#[derive(Debug, Default)]
pub(super) struct LocalEdits(Mutex<Vec<Entry>>);

impl AppDatabase {
    pub(super) fn record_local_edit(&self, org_id: &str, edit: LocalEdit) {
        let mut entries = self.local_edits.0.lock().unwrap_or_else(|e| e.into_inner());
        entries.retain(|entry| entry.at.elapsed() < KEEP);
        entries.push(Entry {
            at: Instant::now(),
            org_id: org_id.to_string(),
            edit,
        });
    }

    /// Edits saved in `org_id` at or after `since`, oldest first.
    pub(crate) fn local_edits_since(&self, org_id: &str, since: Instant) -> Vec<LocalEdit> {
        let entries = self.local_edits.0.lock().unwrap_or_else(|e| e.into_inner());
        entries
            .iter()
            .filter(|entry| entry.org_id == org_id && entry.at >= since)
            .map(|entry| entry.edit.clone())
            .collect()
    }

    /// Forgets that a PR was closed, because it is active again.
    pub(crate) fn forget_local_close(&self, org_id: &str, repository_id: &str, id: i64) {
        let mut entries = self.local_edits.0.lock().unwrap_or_else(|e| e.into_inner());
        entries.retain(|entry| {
            !(entry.org_id == org_id
                && matches!(&entry.edit, LocalEdit::PrClosed { repository_id: repo, pull_request_id }
                    if repo == repository_id && *pull_request_id == id))
        });
    }
}
