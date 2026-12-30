use crate::auth::client_for_organization;
use crate::error::Result;
use crate::prs::{short_ref, vote_label};
use crate::repos::encode_path_segment;
use crate::work_items::{
    mention_candidates_from_history, push_unique_mention_candidate, summarize_mention_candidate,
    MentionCandidate, MENTION_HISTORY_SCAN_LIMIT,
};

use super::helpers::{changed_file, fetch_side, map_threads, ChangeFlags};
use super::iterations::IterationRequests;
use super::participants::participants;
use super::types::*;

/// The threads at their lines in the latest iteration. Without iterations (or
/// when tracking is refused) they keep the lines they were written on.
async fn tracked_threads(
    client: &azdo_client::AdoClient,
    iterations: &IterationRequests,
    pr: &PrLocator,
) -> azdo_client::Result<Vec<azdo_client::GitThread>> {
    let (project, repository, id) = (&pr.project_id, &pr.repository_id, pr.pull_request_id);
    let latest = iterations
        .list(client, pr)
        .await
        .ok()
        .and_then(|list| list.into_iter().map(|iteration| iteration.id).max());
    if let Some(latest) = latest {
        match client
            .list_pull_request_threads_at(project, repository, id, latest)
            .await
        {
            Ok(threads) => return Ok(threads),
            Err(error) => tracing::warn!(%error, "thread tracking failed; using original lines"),
        }
    }
    client
        .list_pull_request_threads(project, repository, id)
        .await
}

impl PrReviewService {
    pub async fn get_review(&self, pr: PrLocator) -> Result<PullRequestReview> {
        let organization = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let (detail, threads) = tokio::try_join!(
            client.get_pull_request_detail(&pr.project_id, &pr.repository_id, pr.pull_request_id,),
            tracked_threads(&client, &self.iterations, &pr),
        )?;

        let me = organization.authenticated_user_id.as_deref();
        let participants = participants(
            detail.created_by.as_ref(),
            &threads,
            detail.reviewers.as_deref().unwrap_or_default(),
            me,
        );
        Ok(PullRequestReview {
            participants,
            pull_request_id: detail.pull_request_id,
            status: detail.status,
            title: detail.title,
            description: detail.description,
            source_ref_name: short_ref(&detail.source_ref_name),
            target_ref_name: short_ref(&detail.target_ref_name),
            created_by: detail.created_by.and_then(|id| id.display_name),
            creation_date: detail.creation_date.map(|date| date.to_rfc3339()),
            is_draft: detail.is_draft.unwrap_or(false),
            auto_complete: detail.auto_complete_set_by.is_some(),
            reviewers: detail
                .reviewers
                .unwrap_or_default()
                .into_iter()
                .map(|reviewer| PrReviewer {
                    is_me: me
                        .zip(reviewer.id.as_deref())
                        .is_some_and(|(me, id)| me.eq_ignore_ascii_case(id)),
                    id: reviewer.id.clone(),
                    display_name: reviewer.display_name.unwrap_or_default(),
                    vote: reviewer.vote,
                    vote_label: vote_label(reviewer.vote).to_string(),
                    is_required: reviewer.is_required,
                })
                .collect(),
            labels: detail
                .labels
                .into_iter()
                .filter(|label| label.active)
                .map(|label| PrLabel {
                    id: label.id,
                    name: label.name,
                })
                .collect(),
            threads: map_threads(threads, me),
        })
    }

    pub async fn list_changes(&self, pr: PrLocator) -> Result<PullRequestChanges> {
        let organization = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let iterations = self.iterations.list(&client, &pr).await?;
        let Some(latest) = iterations.into_iter().max_by_key(|iteration| iteration.id) else {
            return Ok(PullRequestChanges {
                base_commit_id: None,
                target_commit_id: None,
                iteration_id: None,
                compare_to: None,
                files: vec![],
            });
        };
        let entries = client
            .get_pull_request_iteration_changes(
                &pr.project_id,
                &pr.repository_id,
                pr.pull_request_id,
                latest.id,
            )
            .await?;
        let files = entries.into_iter().filter_map(changed_file).collect();
        Ok(PullRequestChanges {
            base_commit_id: latest.common_ref_commit.map(|commit| commit.commit_id),
            target_commit_id: latest.source_ref_commit.map(|commit| commit.commit_id),
            iteration_id: Some(latest.id),
            compare_to: Some(0),
            files,
        })
    }

    pub async fn get_file_diff(&self, input: GetPullRequestFileDiffInput) -> Result<PrFileDiff> {
        let organization = self
            .db
            .resolve_organization(input.pr.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let flags = ChangeFlags::parse(&input.change_type);

        let base_path = input
            .original_path
            .clone()
            .unwrap_or_else(|| input.file_path.clone());

        // The two sides are independent; fetch them concurrently.
        let base_future = async {
            if flags.is_add {
                Ok((None, None))
            } else if let Some(commit) = input.base_commit_id.as_deref() {
                fetch_side(&client, &input.pr, &base_path, commit).await
            } else {
                Ok((None, Some("missing".to_string())))
            }
        };
        let target_future = async {
            if flags.is_delete {
                Ok((None, None))
            } else if let Some(commit) = input.target_commit_id.as_deref() {
                fetch_side(&client, &input.pr, &input.file_path, commit).await
            } else {
                Ok((None, Some("missing".to_string())))
            }
        };
        let ((base_content, base_unavailable_reason), (target_content, target_unavailable_reason)) =
            tokio::try_join!(base_future, target_future)?;

        Ok(PrFileDiff {
            file_path: input.file_path,
            base_content,
            target_content,
            base_unavailable_reason,
            target_unavailable_reason,
        })
    }

    /// Branch policies that apply to the pull request, unmet ones first.
    pub async fn list_policies(&self, pr: PrLocator) -> Result<Vec<PrPolicy>> {
        let organization = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let mut policies: Vec<PrPolicy> = client
            .list_pull_request_policies(&pr.project_id, pr.pull_request_id)
            .await?
            .into_iter()
            .map(|policy| PrPolicy {
                name: policy.name,
                status: policy.status,
                is_blocking: policy.is_blocking,
                minimum_approver_count: policy.minimum_approver_count,
                build_id: policy.build_id,
                build_definition_id: policy.build_definition_id,
            })
            .collect();
        policies.sort_by_key(|policy| (policy.status == "approved", !policy.is_blocking));
        Ok(policies)
    }

    /// Ids of the work items Azure DevOps has linked to the pull request.
    pub async fn list_work_item_ids(&self, pr: PrLocator) -> Result<Vec<i64>> {
        let organization = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        Ok(client
            .list_pull_request_work_item_ids(&pr.project_id, &pr.repository_id, pr.pull_request_id)
            .await?)
    }

    pub async fn list_commits(&self, pr: PrLocator) -> Result<Vec<PrCommit>> {
        let organization = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let commits = client
            .list_pull_request_commits(&pr.project_id, &pr.repository_id, pr.pull_request_id)
            .await?;
        // Azure DevOps resolves the repository GUID in the `_git/{repo}` path,
        // so the commit web URL is built from trusted fields without an extra
        // round-trip (matching the URL guidance in AGENTS.md).
        let base_url = organization.base_url.trim_end_matches('/');
        let repo_segment = encode_path_segment(&pr.repository_id);
        let project_segment = encode_path_segment(&pr.project_id);
        Ok(commits
            .into_iter()
            .map(|commit| {
                let comment = commit
                    .comment
                    .unwrap_or_default()
                    .lines()
                    .next()
                    .unwrap_or_default()
                    .to_string();
                let web_url = Some(format!(
                    "{base_url}/{project_segment}/_git/{repo_segment}/commit/{}",
                    commit.commit_id
                ));
                PrCommit {
                    short_commit_id: commit.commit_id.chars().take(8).collect(),
                    commit_id: commit.commit_id,
                    comment,
                    author_name: commit
                        .author
                        .as_ref()
                        .and_then(|author| author.name.clone()),
                    author_date: commit
                        .author
                        .as_ref()
                        .and_then(|author| author.date)
                        .map(|date| date.to_rfc3339()),
                    web_url,
                }
            })
            .collect())
    }

    pub async fn search_mentions(
        &self,
        input: SearchPullRequestMentionsInput,
    ) -> Result<Vec<MentionCandidate>> {
        let query = input.query.trim();
        let organization = self
            .db
            .resolve_organization(input.organization_id.as_deref())?;
        // People this user mentions often go first, so a common surname does
        // not bury them below the directory's own ordering.
        let mut candidates = match self
            .db
            .list_mention_history(&organization.id, MENTION_HISTORY_SCAN_LIMIT)
        {
            Ok(entries) => mention_candidates_from_history(entries, query),
            Err(error) => {
                tracing::warn!(%error, "failed to load mention history for PR mention candidates");
                Vec::new()
            }
        };
        // A bare "@" lists them at once, without asking the directory.
        // Mentioning yourself is allowed, but never the first offer.
        let me = organization.authenticated_user_id.as_deref();
        let is_me =
            |person: &MentionCandidate| me.is_some_and(|me| me.eq_ignore_ascii_case(&person.id));
        if query.is_empty() {
            candidates.sort_by_key(is_me);
            return Ok(candidates);
        }
        let client = client_for_organization(&organization, &self.secrets)?;
        let identities = client.search_identities(query, 40).await?;
        for candidate in identities
            .into_iter()
            .filter_map(summarize_mention_candidate)
        {
            push_unique_mention_candidate(&mut candidates, candidate);
        }
        candidates.sort_by_key(is_me);
        Ok(candidates)
    }
}
