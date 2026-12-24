use azdo_client::{AdoError, IdentityRefWithVote};

use crate::db::{CachedPr, PrReviewerCount};
use crate::shared_cache::SharedReviewer;

// Active PRs across one project; well above what a project realistically has.
pub(crate) const PROJECT_PR_SYNC_TOP: u32 = 500;

pub(crate) fn short_ref(value: &str) -> String {
    value
        .strip_prefix("refs/heads/")
        .unwrap_or(value)
        .to_string()
}

pub(crate) fn vote_label(vote: i32) -> &'static str {
    match vote {
        10 => "Approved",
        5 => "Approved w/ Suggestions",
        0 => "No Vote",
        -5 => "Waiting",
        -10 => "Rejected",
        _ => "No Vote",
    }
}

/// Resolves the authenticated user's (vote, is_required) for a PR. The user may
/// be a direct individual reviewer, or a reviewer only via a group/team. A group
/// reviewer rolls up its members' votes into `voted_for`; if the user voted that
/// way, surface their vote and treat them as required when the group is required.
/// Falls back to (No Vote, not required) when the user is not found — note a
/// group member who has not voted does not appear in `voted_for`, so that case
/// is not detectable from PR data alone.
pub(crate) fn resolve_reviewer_vote(
    reviewers: &[IdentityRefWithVote],
    user_id: &str,
) -> (i32, bool) {
    if let Some(direct) = reviewers.iter().find(|r| r.id.as_deref() == Some(user_id)) {
        return (direct.vote, direct.is_required);
    }
    reviewers
        .iter()
        .find_map(|group| {
            group
                .voted_for
                .as_deref()?
                .iter()
                .find(|member| member.id.as_deref() == Some(user_id))
                .map(|member| (member.vote, group.is_required))
        })
        .unwrap_or((0, false))
}

pub(crate) fn is_ado_not_found(error: &AdoError) -> bool {
    matches!(error, AdoError::Api { status: 404, .. })
}

/// Browser URL of a pull request, built from trusted fields (see AGENTS.md).
pub(super) fn pull_request_web_url(
    org: &crate::db::Organization,
    project: &str,
    repo: &str,
    id: i64,
) -> String {
    format!(
        "{}/{}/_git/{}/pullrequest/{id}",
        org.base_url,
        crate::repos::encode_path_segment(project),
        crate::repos::encode_path_segment(repo)
    )
}

/// Approvals and reviewer total of each PR, for My Pull Requests.
pub(crate) fn reviewer_counts(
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
