use azdo_client::GitPullRequest;

use super::*;
use crate::db::Organization;
use crate::repos::encode_path_segment;

/// Maps a live Azure DevOps PR into a search summary, falling back to the
/// queried project's id/name when the PR omits repository project metadata.
pub(super) fn live_pr_to_summary(
    org: &Organization,
    default_project_id: &str,
    default_project_name: &str,
    pr: GitPullRequest,
) -> Option<PullRequestSummary> {
    let repo = pr.repository?;
    let (project_id, project_name) = repo
        .project
        .as_ref()
        .map(|project| (project.id.clone(), project.name.clone()))
        .unwrap_or_else(|| {
            (
                default_project_id.to_string(),
                default_project_name.to_string(),
            )
        });
    let web_url = format!(
        "{}/{}/_git/{}/pullrequest/{}",
        org.base_url,
        encode_path_segment(&project_name),
        encode_path_segment(&repo.name),
        pr.pull_request_id
    );
    Some(PullRequestSummary {
        organization_id: org.id.clone(),
        project_id,
        project_name,
        repository_id: repo.id,
        repository_name: repo.name,
        pull_request_id: pr.pull_request_id,
        title: pr.title,
        status: pr.status,
        created_by: pr.created_by.and_then(|u| u.display_name.or(u.unique_name)),
        creation_date: pr.creation_date.to_rfc3339(),
        closed_date: pr.closed_date.map(|date| date.to_rfc3339()),
        source_ref_name: short_ref(&pr.source_ref_name),
        target_ref_name: short_ref(&pr.target_ref_name),
        web_url: Some(web_url),
        is_draft: pr.is_draft.unwrap_or(false),
    })
}
