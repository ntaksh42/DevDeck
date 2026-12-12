//! Live status of one pull request linked to a work item, for the preview's
//! Pull Requests section and the marker in work item grid rows.

use std::collections::HashMap;
use std::sync::Arc;

use azdo_client::{summarize_pr_ci, AdoClient, GitPullRequest, GitThread, IdentityRefWithVote};
use serde::{Deserialize, Serialize};
use tokio::sync::{Mutex, Semaphore};

use crate::auth::client_for_organization;
use crate::error::Result;
use crate::prs::{short_ref, vote_label};

use super::WorkItemService;

/// A grid asks for every visible row at once; keep that from becoming a burst.
const MAX_CONCURRENT_LOOKUPS: usize = 6;
const CLOSED_CACHE_CAP: usize = 2000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetLinkedPullRequestStatusInput {
    pub organization_id: Option<String>,
    pub pull_request_id: i64,
    /// For the preview: also count unresolved comment threads (one more
    /// request) and look for the user's vote in My Reviews.
    #[serde(default)]
    pub include_comments: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LinkedPullRequestStatus {
    pub pull_request_id: i64,
    pub title: String,
    /// `active` | `completed` | `abandoned`.
    pub status: String,
    pub is_draft: bool,
    pub closed_date: Option<String>,
    pub target_branch: String,
    /// Reviewers who approved, with or without suggestions.
    pub approvals: usize,
    pub reviewer_count: usize,
    /// Someone approved, nobody waits or rejects, and every required reviewer approved.
    pub approved: bool,
    /// A reviewer voted "Waiting" or "Rejected".
    pub changes_requested: bool,
    pub has_conflicts: bool,
    /// `succeeded` | `failed` | `in_progress` | `none`; `None` when not looked up.
    pub ci_status: Option<String>,
    pub open_comment_count: Option<usize>,
    /// `None` when the signed-in user is not a reviewer.
    pub my_vote_label: Option<String>,
}

#[derive(Debug, Clone)]
pub(super) struct LinkedPrLookups {
    permits: Arc<Semaphore>,
    /// Completed pull requests do not change any more, so they are read once.
    closed: Arc<Mutex<HashMap<(String, i64), LinkedPullRequestStatus>>>,
}

impl Default for LinkedPrLookups {
    fn default() -> Self {
        Self {
            permits: Arc::new(Semaphore::new(MAX_CONCURRENT_LOOKUPS)),
            closed: Arc::default(),
        }
    }
}

impl WorkItemService {
    /// `None` when the pull request was deleted or is not visible to the user.
    pub async fn linked_pull_request_status(
        &self,
        input: GetLinkedPullRequestStatusInput,
    ) -> Result<Option<LinkedPullRequestStatus>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let key = (organization.id.clone(), input.pull_request_id);
        if let Some(status) = self.linked_prs.closed.lock().await.get(&key) {
            return Ok(Some(status.clone()));
        }
        let _permit = self.linked_prs.permits.acquire().await;
        let client = client_for_organization(&organization, &self.secrets)?;
        let Some(mut status) = fetch_status(
            &client,
            input.pull_request_id,
            organization.authenticated_user_id.as_deref(),
            input.include_comments,
        )
        .await?
        else {
            return Ok(None);
        };
        if status.status == "completed" {
            let mut closed = self.linked_prs.closed.lock().await;
            if closed.len() >= CLOSED_CACHE_CAP {
                closed.clear();
            }
            closed.insert(key, status.clone());
        } else if input.include_comments && status.my_vote_label.is_none() {
            // A reviewer only through a group is not named in the PR until they
            // vote; My Reviews knows about them. Grid rows do not show the vote.
            status.my_vote_label = self
                .db
                .list_review_pull_requests(&organization.id)
                .unwrap_or_default()
                .into_iter()
                .find(|pr| pr.pull_request_id == input.pull_request_id)
                .map(|pr| pr.my_vote_label);
        }
        Ok(Some(status))
    }
}

/// CI and comments are extras: when one cannot be read it stays unknown and the
/// rest is still returned. They are skipped for a pull request that is closed.
pub(super) async fn fetch_status(
    client: &AdoClient,
    pull_request_id: i64,
    user_id: Option<&str>,
    include_comments: bool,
) -> Result<Option<LinkedPullRequestStatus>> {
    let Some(pr) = client.get_pull_request_by_id(pull_request_id).await? else {
        return Ok(None);
    };
    let mut status = summarize(&pr, user_id);
    let location = pr.repository.as_ref().and_then(|repository| {
        let project = repository.project.as_ref()?;
        Some((project.id.clone(), repository.id.clone()))
    });
    if let Some((project_id, repository_id)) = location.filter(|_| pr.status == "active") {
        let (checks, builds, threads) = tokio::join!(
            client.list_pull_request_statuses(&project_id, &repository_id, pull_request_id),
            client.get_pull_request_build_state(&project_id, pull_request_id),
            async {
                if !include_comments {
                    return None;
                }
                client
                    .list_pull_request_threads(&project_id, &repository_id, pull_request_id)
                    .await
                    .ok()
            },
        );
        let checks = checks.ok().map(|checks| summarize_pr_ci(&checks).state);
        status.ci_status = match (checks, builds.ok()) {
            (Some(a), Some(b)) => Some(a.worst(b)),
            (a, b) => a.or(b),
        }
        .map(|state| state.as_str().to_string());
        status.open_comment_count =
            threads.map(|threads| threads.iter().filter(|thread| is_open(thread)).count());
    }
    Ok(Some(status))
}

fn summarize(pr: &GitPullRequest, user_id: Option<&str>) -> LinkedPullRequestStatus {
    let reviewers = pr.reviewers.as_deref().unwrap_or_default();
    let approvals = reviewers.iter().filter(|r| r.vote >= 5).count();
    let changes_requested = reviewers.iter().any(|r| r.vote < 0);
    LinkedPullRequestStatus {
        pull_request_id: pr.pull_request_id,
        title: pr.title.clone(),
        status: pr.status.clone(),
        is_draft: pr.is_draft.unwrap_or(false),
        closed_date: pr.closed_date.map(|date| date.to_rfc3339()),
        target_branch: short_ref(&pr.target_ref_name),
        approvals,
        reviewer_count: reviewers.len(),
        approved: approvals > 0
            && !changes_requested
            && reviewers.iter().all(|r| !r.is_required || r.vote >= 5),
        changes_requested,
        has_conflicts: pr.status == "active" && pr.merge_status.as_deref() == Some("conflicts"),
        ci_status: None,
        open_comment_count: None,
        my_vote_label: user_id
            .and_then(|user_id| own_vote(reviewers, user_id))
            .map(|vote| vote_label(vote).to_string()),
    }
}

/// The user's vote, cast directly or rolled up into a group reviewer.
fn own_vote(reviewers: &[IdentityRefWithVote], user_id: &str) -> Option<i32> {
    let is_user = |r: &&IdentityRefWithVote| {
        r.id.as_deref()
            .is_some_and(|id| id.eq_ignore_ascii_case(user_id))
    };
    reviewers
        .iter()
        .find(is_user)
        .or_else(|| {
            reviewers
                .iter()
                .filter_map(|group| group.voted_for.as_deref())
                .flatten()
                .find(is_user)
        })
        .map(|r| r.vote)
}

/// A discussion someone still has to resolve. Threads Azure DevOps writes
/// itself (votes, pushes) carry no status or only system comments.
fn is_open(thread: &GitThread) -> bool {
    !thread.is_deleted
        && matches!(thread.status.as_deref(), Some("active" | "pending"))
        && thread.comments.as_deref().is_some_and(|comments| {
            comments
                .iter()
                .any(|c| !c.is_deleted && c.comment_type.as_deref() != Some("system"))
        })
}
