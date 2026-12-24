//! Cached pull requests looked up by number, for the work items that link them.
//! Pull request numbers are unique within an organization.

use rusqlite::params;

use crate::error::{AppError, Result};

use super::prs::{map_cached_pr, map_cached_review_pr};
use super::{AppDatabase, CachedPr, CachedReviewPr};

fn id_list(ids: &[i64]) -> Result<String> {
    serde_json::to_string(ids).map_err(|e| AppError::Database(e.to_string()))
}

impl AppDatabase {
    /// The active PRs among `ids`, however many PRs the organization has.
    pub(crate) fn active_pull_requests_by_id(
        &self,
        org_id: &str,
        ids: &[i64],
    ) -> Result<Vec<CachedPr>> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let conn = self.open()?;
        let mut stmt = conn.prepare(
            "SELECT org_id, project_id, project_name, repository_id, repository_name,
                    pull_request_id, title, status, created_by, created_by_id, creation_date,
                    source_ref_name, target_ref_name, web_url, is_draft
             FROM pull_requests
             WHERE org_id = ?1 AND status = 'active'
               AND pull_request_id IN (SELECT value FROM json_each(?2))",
        )?;
        let rows = stmt.query_map(params![org_id, id_list(ids)?], map_cached_pr)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    /// The My Reviews rows among `ids`.
    pub(crate) fn review_pull_requests_by_id(
        &self,
        org_id: &str,
        ids: &[i64],
    ) -> Result<Vec<CachedReviewPr>> {
        if ids.is_empty() {
            return Ok(Vec::new());
        }
        let conn = self.open()?;
        let mut stmt = conn.prepare(
            "SELECT org_id, project_id, project_name, repository_id, repository_name,
                    pull_request_id, title, created_by, creation_date, target_ref_name,
                    web_url, my_vote, my_vote_label, my_is_required, is_draft, merge_status,
                    ci_status, ci_context, ci_check_count, source_commit_id
             FROM review_pull_requests
             WHERE org_id = ?1 AND pull_request_id IN (SELECT value FROM json_each(?2))",
        )?;
        let rows = stmt.query_map(params![org_id, id_list(ids)?], map_cached_review_pr)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }
}
