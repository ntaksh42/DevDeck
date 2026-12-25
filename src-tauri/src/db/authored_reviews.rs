use rusqlite::params;

use super::prs::map_cached_pr;
use super::{AppDatabase, CachedCreatedPr, CachedReviewPr, Organization};
use crate::error::Result;

impl AppDatabase {
    /// Active PRs of `org_id` created by the identity `user_id`, newest first.
    pub fn list_created_pull_requests(
        &self,
        org_id: &str,
        user_id: &str,
    ) -> Result<Vec<CachedCreatedPr>> {
        let conn = self.open()?;
        let mut stmt = conn.prepare(
            r#"
            SELECT p.org_id, p.project_id, p.project_name, p.repository_id, p.repository_name,
                   p.pull_request_id, p.title, p.status, p.created_by, p.created_by_id,
                   p.creation_date, p.source_ref_name, p.target_ref_name, p.web_url, p.is_draft,
                   COALESCE(c.approvals, 0), COALESCE(c.reviewer_count, 0),
                   r.merge_status, r.ci_status, r.ci_context, COALESCE(r.ci_check_count, 0),
                   COALESCE(m.ready, 0)
            FROM pull_requests p
            LEFT JOIN pr_reviewer_counts c ON c.org_id = p.org_id
              AND c.repository_id = p.repository_id AND c.pull_request_id = p.pull_request_id
            LEFT JOIN review_pull_requests r ON r.org_id = p.org_id
              AND r.repository_id = p.repository_id AND r.pull_request_id = p.pull_request_id
            LEFT JOIN pr_merge_readiness m ON m.org_id = p.org_id
              AND m.repository_id = p.repository_id AND m.pull_request_id = p.pull_request_id
            WHERE p.org_id = ?1 AND p.status = 'active' AND p.created_by_id = ?2 COLLATE NOCASE
            ORDER BY p.creation_date DESC
            LIMIT 1000
            "#,
        )?;
        let rows = stmt.query_map(params![org_id, user_id], |row| {
            Ok(CachedCreatedPr {
                pr: map_cached_pr(row)?,
                approvals: row.get(15)?,
                reviewer_count: row.get(16)?,
                merge_status: row.get(17)?,
                ci_status: row.get(18)?,
                ci_context: row.get(19)?,
                ci_check_count: row.get(20)?,
                ready_to_merge: row.get(21)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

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
