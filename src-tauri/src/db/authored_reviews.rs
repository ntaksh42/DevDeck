use super::{AppDatabase, CachedReviewPr, Organization};
use crate::error::Result;

impl AppDatabase {
    /// For explicit requests and snooze metadata only. Automatic review
    /// candidates still come exclusively from the review inbox.
    pub(crate) fn authored_reviews(&self, org: &Organization) -> Result<Vec<CachedReviewPr>> {
        let Some(user) = org.authenticated_user_id.as_deref() else {
            return Ok(Vec::new());
        };
        Ok(self
            .list_created_pull_requests(&org.id, user)?
            .into_iter()
            .map(|row| {
                let pr = row.pr;
                CachedReviewPr {
                    org_id: pr.org_id,
                    project_id: pr.project_id,
                    project_name: pr.project_name,
                    repository_id: pr.repository_id,
                    repository_name: pr.repository_name,
                    pull_request_id: pr.pull_request_id,
                    title: pr.title,
                    created_by: pr.created_by,
                    creation_date: pr.creation_date,
                    target_ref_name: pr.target_ref_name,
                    web_url: pr.web_url,
                    is_draft: pr.is_draft,
                    source_commit_id: pr.source_commit_id,
                    my_vote: 0,
                    my_vote_label: "No Vote".into(),
                    my_is_required: false,
                    merge_status: row.merge_status,
                    ci_status: row.ci_status,
                    ci_context: row.ci_context,
                    ci_check_count: row.ci_check_count,
                }
            })
            .collect())
    }
}
