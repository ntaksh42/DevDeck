//! Keeps votes cast and PRs closed in the app while a sync was fetching.

use std::collections::{HashMap, HashSet};
use std::time::Instant;

use super::sync_fetch::SHARED_CACHE_FRESHNESS;
use crate::db::{AppDatabase, CachedPr, CachedReviewPr, LocalEdit};

type Key = (String, i64);

/// PRs closed since the oldest snapshot this sync may have used: the active
/// list can come from the shared cache, written a little before the sync began.
fn closed_keys(db: &AppDatabase, org_id: &str, started: Instant) -> HashSet<Key> {
    let since = started
        .checked_sub(SHARED_CACHE_FRESHNESS)
        .unwrap_or(started);
    db.local_edits_since(org_id, since)
        .into_iter()
        .filter_map(|edit| match edit {
            LocalEdit::PrClosed {
                repository_id,
                pull_request_id,
            } => Some((repository_id, pull_request_id)),
            _ => None,
        })
        .collect()
}

pub(super) fn drop_closed(
    db: &AppDatabase,
    org_id: &str,
    started: Instant,
    prs: &mut Vec<CachedPr>,
) {
    let closed = closed_keys(db, org_id, started);
    if !closed.is_empty() {
        prs.retain(|pr| !closed.contains(&(pr.repository_id.clone(), pr.pull_request_id)));
    }
}

pub(super) fn apply_to_reviews(
    db: &AppDatabase,
    org_id: &str,
    started: Instant,
    reviews: &mut Vec<CachedReviewPr>,
) {
    let closed = closed_keys(db, org_id, started);
    let votes: HashMap<Key, (i32, String)> = db
        .local_edits_since(org_id, started)
        .into_iter()
        .filter_map(|edit| match edit {
            LocalEdit::PrVote {
                repository_id,
                pull_request_id,
                vote,
                vote_label,
            } => Some(((repository_id, pull_request_id), (vote, vote_label))),
            _ => None,
        })
        .collect();
    if closed.is_empty() && votes.is_empty() {
        return;
    }
    reviews.retain_mut(|pr| {
        let key = (pr.repository_id.clone(), pr.pull_request_id);
        if let Some((vote, label)) = votes.get(&key) {
            pr.my_vote = *vote;
            pr.my_vote_label = label.clone();
        }
        !closed.contains(&key)
    });
}
