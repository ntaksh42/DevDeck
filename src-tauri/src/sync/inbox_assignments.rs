//! Inbox rows for new assignments: a work item assigned to the user, and a pull
//! request that asks for their review.
//!
//! What is new is found by comparing the cached lists before and after a sync,
//! as the notifications do, so what was already assigned when the organization
//! was added stays out. A row finishes by itself once there is nothing left to
//! do about the assignment: the user voted, or it is closed or no longer theirs.

use std::collections::{HashMap, HashSet};

use azdo_client::AdoClient;

use crate::db::{
    AppDatabase, CachedReviewPr, CachedWorkItem, NewInboxItem, Organization, StateInboxRef,
};
use crate::prs::InboxUpdate;

use super::SyncBudget;

const KIND_REVIEW_REQUEST: &str = "pr_review_request";
const KIND_ASSIGNED: &str = "wi_assigned";
const CHANGED_BY: &str = "System.ChangedBy";

/// `previous` is `None` when there is nothing to compare with: the first sync,
/// or a snapshot that could not be read. Nothing is added then.
pub(super) fn update_review_requests(
    db: &AppDatabase,
    org: &Organization,
    previous: Option<&[CachedReviewPr]>,
    current: &[CachedReviewPr],
    complete_project_ids: &[String],
) -> InboxUpdate {
    let known: Option<HashSet<_>> = previous.map(|prs| prs.iter().map(review_key).collect());
    let new_items: Vec<NewInboxItem> = current
        .iter()
        .filter(|pr| pr.my_vote == 0)
        .filter(|pr| {
            known
                .as_ref()
                .is_some_and(|known| !known.contains(&review_key(pr)))
        })
        .map(|pr| NewInboxItem {
            organization_id: org.id.clone(),
            kind: KIND_REVIEW_REQUEST.into(),
            subject_id: pr.pull_request_id,
            project_id: pr.project_id.clone(),
            project_name: pr.project_name.clone(),
            repository_id: pr.repository_id.clone(),
            repository_name: pr.repository_name.clone(),
            thread_id: 0,
            comment_id: 0,
            title: pr.title.clone(),
            author: pr.created_by.clone(),
            snippet: None,
            web_url: pr.web_url.clone(),
            file_path: None,
            line: None,
        })
        .collect();

    let votes: HashMap<_, i32> = current
        .iter()
        .map(|pr| (review_key(pr), pr.my_vote))
        .collect();
    apply(db, org, KIND_REVIEW_REQUEST, &new_items, |row| {
        match votes.get(&(row.repository_id.as_str(), row.subject_id)) {
            Some(vote) => *vote != 0,
            // Missing is evidence only when the project was read completely.
            None => complete_project_ids.contains(&row.project_id),
        }
    })
}

fn review_key(pr: &CachedReviewPr) -> (&str, i64) {
    (pr.repository_id.as_str(), pr.pull_request_id)
}

/// `previous` as in `update_review_requests`. `current` keeps the items of a
/// project that failed to sync, and leaves out completed ones.
pub(super) async fn update_assigned_work_items(
    db: &AppDatabase,
    client: &AdoClient,
    org: &Organization,
    budget: &SyncBudget,
    previous: Option<&[CachedWorkItem]>,
    current: &[CachedWorkItem],
) -> InboxUpdate {
    let known: Option<HashSet<i64>> = previous.map(|items| items.iter().map(|wi| wi.id).collect());
    let new: Vec<&CachedWorkItem> = current
        .iter()
        .filter(|wi| known.as_ref().is_some_and(|known| !known.contains(&wi.id)))
        .collect();
    let changed_by = last_changed_by(client, org, budget, &new).await;
    let new_items: Vec<NewInboxItem> = new
        .into_iter()
        // Taking an item oneself needs no reminder.
        .filter(|wi| !changed_by.get(&wi.id).is_some_and(|by| by.is_me))
        .map(|wi| NewInboxItem {
            organization_id: org.id.clone(),
            kind: KIND_ASSIGNED.into(),
            subject_id: wi.id,
            project_id: wi.project_id.clone(),
            project_name: wi.project_name.clone(),
            repository_id: String::new(),
            repository_name: String::new(),
            thread_id: 0,
            comment_id: 0,
            title: wi.title.clone(),
            author: changed_by.get(&wi.id).and_then(|by| by.name.clone()),
            snippet: None,
            web_url: wi.web_url.clone(),
            file_path: None,
            line: None,
        })
        .collect();

    let mine: HashSet<i64> = current.iter().map(|wi| wi.id).collect();
    apply(db, org, KIND_ASSIGNED, &new_items, |row| {
        !mine.contains(&row.subject_id)
    })
}

struct ChangedBy {
    name: Option<String>,
    is_me: bool,
}

/// Who changed each item last, which right after an assignment is who made it.
/// Empty when that cannot be read: the items are then listed without a name.
async fn last_changed_by(
    client: &AdoClient,
    org: &Organization,
    budget: &SyncBudget,
    items: &[&CachedWorkItem],
) -> HashMap<i64, ChangedBy> {
    if items.is_empty() {
        return HashMap::new();
    }
    let Ok(_permit) = budget.clone().acquire_owned().await else {
        return HashMap::new();
    };
    let ids = items.iter().map(|wi| wi.id).collect();
    match client
        .get_visible_work_items_batch_org(ids, vec![CHANGED_BY.into()])
        .await
    {
        Ok(rows) => rows
            .iter()
            .filter_map(|row| {
                let identity = row.fields.get(CHANGED_BY)?;
                let text = |key: &str| identity.get(key).and_then(|value| value.as_str());
                let me = org.authenticated_user_id.as_deref();
                Some((
                    row.id,
                    ChangedBy {
                        name: text("displayName").map(str::to_string),
                        is_me: me.is_some_and(|me| {
                            text("id").is_some_and(|id| id.eq_ignore_ascii_case(me))
                        }),
                    },
                ))
            })
            .collect(),
        Err(e) => {
            tracing::warn!(org = %org.name, error = ?e, "inbox: failed to read who assigned work items");
            HashMap::new()
        }
    }
}

/// Adds the new rows and finishes those of `kind` that `is_over` says are done with.
fn apply(
    db: &AppDatabase,
    org: &Organization,
    kind: &str,
    new_items: &[NewInboxItem],
    is_over: impl Fn(&StateInboxRef) -> bool,
) -> InboxUpdate {
    let mut update = InboxUpdate::default();
    match db.insert_inbox_items(new_items) {
        Ok(count) => update.added += count,
        Err(e) => {
            tracing::warn!(org = %org.name, kind, error = ?e, "inbox: failed to add assignments")
        }
    }
    let over: Vec<i64> = match db.unfinished_inbox_refs(&org.id, &[kind]) {
        Ok(rows) => rows
            .iter()
            .filter(|row| is_over(row))
            .map(|row| row.id)
            .collect(),
        Err(e) => {
            tracing::warn!(org = %org.name, kind, error = ?e, "inbox: failed to read assignments");
            return update;
        }
    };
    match db.set_inbox_item_state(&over, "done", None) {
        Ok(count) => update.resolved += count,
        Err(e) => {
            tracing::warn!(org = %org.name, kind, error = ?e, "inbox: failed to finish assignments")
        }
    }
    update
}

#[cfg(test)]
#[path = "inbox_assignments_tests.rs"]
mod tests;
