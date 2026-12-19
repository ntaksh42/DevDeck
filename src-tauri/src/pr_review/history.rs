//! Commits that touched one file, for tracing where a line came from.

use azdo_client::CommitSearchCriteria;

use super::{FileCommit, ListFileCommitsInput, PrReviewService};
use crate::auth::client_for_organization;
use crate::error::{AppError, Result};
use crate::repos::encode_path_segment;

/// Commits read per request; a line is traced through these only.
const MAX_COMMITS: u32 = 40;

impl PrReviewService {
    /// Newest first, starting at `commit_id`, each with the pull request that
    /// brought it in when there is one.
    pub async fn list_file_commits(&self, input: ListFileCommitsInput) -> Result<Vec<FileCommit>> {
        let pr = &input.pr;
        let organization = self
            .db
            .resolve_organization(pr.organization_id.as_deref())?;
        if organization.provider_kind != "azdo" {
            return Err(AppError::NotSupported(
                "line history is only available for Azure DevOps".into(),
            ));
        }
        let client = client_for_organization(&organization, &self.secrets)?;
        let criteria = CommitSearchCriteria {
            commit: Some(input.commit_id.clone()),
            item_path: Some(input.file_path.clone()),
            top: Some(MAX_COMMITS),
            ..Default::default()
        };
        let commits = client
            .list_commits(&pr.project_id, &pr.repository_id, criteria)
            .await?;
        let ids: Vec<&str> = commits.iter().map(|c| c.commit_id.as_str()).collect();
        // The pull request only adds a link; the history is useful without it.
        let mut pull_requests = if ids.is_empty() {
            Default::default()
        } else {
            client
                .list_pull_requests_for_commits(&pr.repository_id, &ids)
                .await
                .unwrap_or_else(|error| {
                    tracing::warn!(%error, "failed to load pull requests for file commits");
                    Default::default()
                })
        };
        let repo_url = format!(
            "{}/{}/_git/{}",
            organization.base_url.trim_end_matches('/'),
            encode_path_segment(&pr.project_id),
            encode_path_segment(&pr.repository_id)
        );
        Ok(commits
            .into_iter()
            .map(|commit| {
                let source = pull_requests
                    .remove(&commit.commit_id)
                    .and_then(|list| list.into_iter().next());
                let web_url = match &source {
                    Some(found) => format!("{repo_url}/pullrequest/{}", found.pull_request_id),
                    None => format!("{repo_url}/commit/{}", commit.commit_id),
                };
                let comment = commit.comment.unwrap_or_default();
                let author = commit.author;
                FileCommit {
                    comment: comment.lines().next().unwrap_or_default().to_string(),
                    author_date: author
                        .as_ref()
                        .and_then(|a| a.date)
                        .map(|date| date.to_rfc3339()),
                    author_name: author.and_then(|a| a.name),
                    pull_request_id: source.as_ref().map(|found| found.pull_request_id),
                    pull_request_title: source.map(|found| found.title),
                    commit_id: commit.commit_id,
                    web_url,
                }
            })
            .collect())
    }
}
