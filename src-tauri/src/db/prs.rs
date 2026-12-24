use rusqlite::{params, Connection};

use crate::error::Result;

use super::AppDatabase;

#[derive(Debug, Clone)]
pub struct CachedPr {
    pub org_id: String,
    pub project_id: String,
    pub project_name: String,
    pub repository_id: String,
    pub repository_name: String,
    pub pull_request_id: i64,
    pub title: String,
    pub status: String,
    pub created_by: Option<String>,
    /// Author's identity GUID (`createdBy.id` from the PR API), distinct from
    /// the display-name `created_by` above. Needed to answer "did I create
    /// this PR" by exact identity match rather than a display-name guess;
    /// waypoint's Quick Launch also reads this column directly to compute the
    /// same thing against its own authenticated user id.
    pub created_by_id: Option<String>,
    pub creation_date: String,
    pub source_ref_name: String,
    pub target_ref_name: String,
    pub web_url: Option<String>,
    pub is_draft: bool,
    /// Passed on to group review rows; not stored in `pull_requests`.
    pub source_commit_id: Option<String>,
}

/// An active PR with how many reviewers approved it, as My Pull Requests lists it.
#[derive(Debug, Clone)]
pub struct CachedCreatedPr {
    pub pr: CachedPr,
    pub approvals: i64,
    pub reviewer_count: i64,
    pub merge_status: Option<String>,
    pub ci_status: Option<String>,
    pub ci_context: Option<String>,
    pub ci_check_count: i64,
}

/// Approval tally of one synced PR.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrReviewerCount {
    pub repository_id: String,
    pub pull_request_id: i64,
    pub approvals: i64,
    pub reviewer_count: i64,
}

#[derive(Debug, Clone)]
pub struct CachedReviewPr {
    pub org_id: String,
    pub project_id: String,
    pub project_name: String,
    pub repository_id: String,
    pub repository_name: String,
    pub pull_request_id: i64,
    pub title: String,
    pub created_by: Option<String>,
    pub creation_date: String,
    pub target_ref_name: String,
    pub web_url: Option<String>,
    pub my_vote: i32,
    pub my_vote_label: String,
    pub my_is_required: bool,
    pub is_draft: bool,
    pub merge_status: Option<String>,
    /// Aggregate CI verdict: `succeeded` | `failed` | `in_progress` | `none`.
    /// `None` means CI was never fetched for this PR (e.g. beyond the sync cap
    /// or the status fetch failed), which the UI renders the same as `none`.
    pub ci_status: Option<String>,
    /// Name of the most relevant status check, shown in the CI tooltip.
    pub ci_context: Option<String>,
    /// How many checks the verdict was aggregated from.
    pub ci_check_count: i64,
    /// Tip of the source branch; `None` when the sync did not see it.
    pub source_commit_id: Option<String>,
}

impl AppDatabase {
    pub fn search_pull_requests(
        &self,
        org_id: &str,
        project_id: Option<&str>,
        repository_id: Option<&str>,
        status: Option<&str>,
    ) -> Result<Vec<CachedPr>> {
        let conn = self.open()?;
        search_pull_requests(&conn, org_id, project_id, repository_id, status)
    }

    /// Replaces cached pull requests for the repositories that synced
    /// successfully; rows of other repositories are preserved.
    #[cfg(test)]
    pub fn replace_pull_requests_for_projects(
        &self,
        org_id: &str,
        synced_project_ids: &[&str],
        prs: &[CachedPr],
    ) -> Result<()> {
        self.replace_pull_request_snapshot(org_id, synced_project_ids, None, &[], prs)
    }

    pub(crate) fn replace_pull_request_snapshot(
        &self,
        org_id: &str,
        synced_project_ids: &[&str],
        creator_id: Option<&str>,
        creator_projects: &[String],
        prs: &[CachedPr],
    ) -> Result<()> {
        let conn = self.open()?;
        let tx = conn.unchecked_transaction()?;
        for &project_id in synced_project_ids {
            tx.execute(
                "DELETE FROM pull_requests WHERE org_id = ?1 AND project_id = ?2",
                rusqlite::params![org_id, project_id],
            )?;
        }
        for project_id in creator_projects {
            tx.execute(
                "DELETE FROM pull_requests WHERE org_id = ?1 AND project_id = ?2 AND created_by_id = ?3 COLLATE NOCASE",
                params![org_id, project_id, creator_id],
            )?;
        }
        upsert_pull_requests(&tx, prs)?;
        tx.commit()?;
        Ok(())
    }

    /// Stores the approval tallies of just-synced PRs and drops tallies whose PR
    /// is no longer cached.
    pub fn save_pr_reviewer_counts(&self, org_id: &str, counts: &[PrReviewerCount]) -> Result<()> {
        let conn = self.open()?;
        let tx = conn.unchecked_transaction()?;
        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO pr_reviewer_counts                     (org_id, repository_id, pull_request_id, approvals, reviewer_count)                  VALUES (?1, ?2, ?3, ?4, ?5)                  ON CONFLICT(org_id, repository_id, pull_request_id) DO UPDATE SET                     approvals = excluded.approvals, reviewer_count = excluded.reviewer_count",
            )?;
            for count in counts {
                stmt.execute(params![
                    org_id,
                    count.repository_id,
                    count.pull_request_id,
                    count.approvals,
                    count.reviewer_count
                ])?;
            }
        }
        tx.execute(
            "DELETE FROM pr_reviewer_counts WHERE org_id = ?1 AND NOT EXISTS (                 SELECT 1 FROM pull_requests p WHERE p.org_id = pr_reviewer_counts.org_id                   AND p.repository_id = pr_reviewer_counts.repository_id                   AND p.pull_request_id = pr_reviewer_counts.pull_request_id)",
            params![org_id],
        )?;
        tx.commit()?;
        Ok(())
    }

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
                   r.merge_status, r.ci_status, r.ci_context, COALESCE(r.ci_check_count, 0)
            FROM pull_requests p
            LEFT JOIN pr_reviewer_counts c ON c.org_id = p.org_id
              AND c.repository_id = p.repository_id AND c.pull_request_id = p.pull_request_id
            LEFT JOIN review_pull_requests r ON r.org_id = p.org_id
              AND r.repository_id = p.repository_id AND r.pull_request_id = p.pull_request_id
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
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn list_review_pull_requests(&self, org_id: &str) -> Result<Vec<CachedReviewPr>> {
        let conn = self.open()?;
        list_review_pull_requests(&conn, org_id)
    }

    pub fn replace_review_pull_requests(&self, org_id: &str, prs: &[CachedReviewPr]) -> Result<()> {
        let conn = self.open()?;
        let tx = conn.unchecked_transaction()?;
        delete_review_rows_absent_from(&tx, org_id, None, prs)?;
        upsert_review_pull_requests(&tx, prs)?;
        tx.commit()?;
        Ok(())
    }

    /// Replaces review rows only for the projects that synced successfully, so a
    /// failing project keeps its previous rows without freezing every other
    /// project's list.
    pub fn replace_review_pull_requests_for_projects(
        &self,
        org_id: &str,
        synced_project_ids: &[&str],
        prs: &[CachedReviewPr],
    ) -> Result<()> {
        let conn = self.open()?;
        let tx = conn.unchecked_transaction()?;
        if !synced_project_ids.is_empty() {
            populate_sync_review_keys(&tx, prs)?;
            for &project_id in synced_project_ids {
                delete_review_rows_with_keys(&tx, org_id, Some(project_id))?;
            }
        }
        upsert_review_pull_requests(&tx, prs)?;
        tx.commit()?;
        Ok(())
    }

    /// Reflects a freshly cast vote in the cached review row so the grid does
    /// not show a stale vote until the next background sync. Returns the number
    /// of rows updated; `0` means the PR is not in the My Reviews cache (e.g.
    /// it was opened from search or a direct URL), so the caller can decide
    /// whether the miss matters instead of treating it as a silent success.
    pub fn update_review_pr_vote(
        &self,
        org_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        vote: i32,
        vote_label: &str,
    ) -> Result<usize> {
        let edit = super::LocalEdit::PrVote {
            repository_id: repository_id.to_string(),
            pull_request_id,
            vote,
            vote_label: vote_label.to_string(),
        };
        self.record_local_edit(org_id, edit);
        let conn = self.open()?;
        let updated = conn.execute(
            "UPDATE review_pull_requests SET my_vote = ?4, my_vote_label = ?5 \
             WHERE org_id = ?1 AND repository_id = ?2 AND pull_request_id = ?3",
            params![org_id, repository_id, pull_request_id, vote, vote_label],
        )?;
        Ok(updated)
    }
}

fn upsert_pull_requests(conn: &Connection, prs: &[CachedPr]) -> Result<()> {
    let mut stmt = conn.prepare_cached(
        r#"
        INSERT INTO pull_requests(
            org_id, project_id, project_name, repository_id, repository_name,
            pull_request_id, title, status, created_by, created_by_id, creation_date,
            source_ref_name, target_ref_name, web_url, is_draft
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
        ON CONFLICT(org_id, repository_id, pull_request_id) DO UPDATE SET
            project_id = excluded.project_id,
            project_name = excluded.project_name,
            repository_name = excluded.repository_name,
            title = excluded.title,
            status = excluded.status,
            created_by = excluded.created_by,
            created_by_id = excluded.created_by_id,
            creation_date = excluded.creation_date,
            source_ref_name = excluded.source_ref_name,
            target_ref_name = excluded.target_ref_name,
            web_url = excluded.web_url,
            is_draft = excluded.is_draft
        "#,
    )?;
    for pr in prs {
        stmt.execute(params![
            pr.org_id,
            pr.project_id,
            pr.project_name,
            pr.repository_id,
            pr.repository_name,
            pr.pull_request_id,
            pr.title,
            pr.status,
            pr.created_by,
            pr.created_by_id,
            pr.creation_date,
            pr.source_ref_name,
            pr.target_ref_name,
            pr.web_url,
            pr.is_draft
        ])?;
    }
    Ok(())
}

fn search_pull_requests(
    conn: &Connection,
    org_id: &str,
    project_id: Option<&str>,
    repository_id: Option<&str>,
    status: Option<&str>,
) -> Result<Vec<CachedPr>> {
    let mut stmt = conn.prepare(
        r#"
        SELECT org_id, project_id, project_name, repository_id, repository_name,
               pull_request_id, title, status, created_by, created_by_id, creation_date,
               source_ref_name, target_ref_name, web_url, is_draft
        FROM pull_requests
        WHERE org_id = ?1
          AND (?2 IS NULL OR project_id = ?2)
          AND (?3 IS NULL OR repository_id = ?3)
          AND (?4 IS NULL OR status = ?4)
        ORDER BY creation_date DESC
        LIMIT 500
        "#,
    )?;
    let rows = stmt.query_map(
        params![org_id, project_id, repository_id, status],
        map_cached_pr,
    )?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row?);
    }
    Ok(result)
}

/// Deletes the review rows (of one project, or the whole org) that are not in
/// `prs`. Rows that stay are updated in place by the upsert, so values it keeps
/// on purpose (the last known CI verdict) survive the refresh.
fn delete_review_rows_absent_from(
    conn: &Connection,
    org_id: &str,
    project_id: Option<&str>,
    prs: &[CachedReviewPr],
) -> Result<()> {
    populate_sync_review_keys(conn, prs)?;
    delete_review_rows_with_keys(conn, org_id, project_id)
}

fn populate_sync_review_keys(conn: &Connection, prs: &[CachedReviewPr]) -> Result<()> {
    conn.execute_batch("CREATE TEMP TABLE IF NOT EXISTS sync_review_keys(repository_id TEXT NOT NULL, pull_request_id INTEGER NOT NULL, PRIMARY KEY (repository_id, pull_request_id)); DELETE FROM sync_review_keys;")?;
    let mut insert = conn.prepare_cached(
        "INSERT OR IGNORE INTO sync_review_keys(repository_id, pull_request_id) VALUES (?1, ?2)",
    )?;
    for pr in prs {
        insert.execute(params![pr.repository_id, pr.pull_request_id])?;
    }
    Ok(())
}

fn delete_review_rows_with_keys(
    conn: &Connection,
    org_id: &str,
    project_id: Option<&str>,
) -> Result<()> {
    conn.execute(
        "DELETE FROM review_pull_requests WHERE org_id = ?1 AND (?2 IS NULL OR project_id = ?2) AND NOT EXISTS (SELECT 1 FROM sync_review_keys k WHERE k.repository_id = review_pull_requests.repository_id AND k.pull_request_id = review_pull_requests.pull_request_id)",
        params![org_id, project_id],
    )?;
    Ok(())
}

fn upsert_review_pull_requests(conn: &Connection, prs: &[CachedReviewPr]) -> Result<()> {
    let mut stmt = conn.prepare_cached(
        r#"
        INSERT INTO review_pull_requests(
            org_id, project_id, project_name, repository_id, repository_name,
            pull_request_id, title, created_by, creation_date, target_ref_name,
            web_url, my_vote, my_vote_label, my_is_required, is_draft, merge_status,
            ci_status, ci_context, ci_check_count, ci_status_updated_at, source_commit_id
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)
        ON CONFLICT(org_id, repository_id, pull_request_id) DO UPDATE SET
            project_id = excluded.project_id,
            project_name = excluded.project_name,
            repository_name = excluded.repository_name,
            title = excluded.title,
            created_by = excluded.created_by,
            creation_date = excluded.creation_date,
            target_ref_name = excluded.target_ref_name,
            web_url = excluded.web_url,
            my_vote = excluded.my_vote,
            my_vote_label = excluded.my_vote_label,
            my_is_required = excluded.my_is_required,
            is_draft = excluded.is_draft,
            merge_status = excluded.merge_status,
            source_commit_id = COALESCE(excluded.source_commit_id, source_commit_id),
            -- A NULL verdict means CI was not fetched this pass (beyond the scan
            -- cap or the fetch failed); keep the last known one.
            ci_context = CASE WHEN excluded.ci_status IS NULL THEN ci_context ELSE excluded.ci_context END,
            ci_check_count = CASE WHEN excluded.ci_status IS NULL THEN ci_check_count ELSE excluded.ci_check_count END,
            ci_status_updated_at = CASE WHEN excluded.ci_status IS NULL THEN ci_status_updated_at ELSE excluded.ci_status_updated_at END,
            ci_status = COALESCE(excluded.ci_status, ci_status)
        "#,
    )?;
    let now = chrono::Utc::now().to_rfc3339();
    for pr in prs {
        // Only stamp a fetch time when CI was actually resolved for this PR.
        let ci_updated_at = pr.ci_status.as_ref().map(|_| now.as_str());
        stmt.execute(params![
            pr.org_id,
            pr.project_id,
            pr.project_name,
            pr.repository_id,
            pr.repository_name,
            pr.pull_request_id,
            pr.title,
            pr.created_by,
            pr.creation_date,
            pr.target_ref_name,
            pr.web_url,
            pr.my_vote,
            pr.my_vote_label,
            pr.my_is_required as i32,
            pr.is_draft as i32,
            pr.merge_status,
            pr.ci_status,
            pr.ci_context,
            pr.ci_check_count,
            ci_updated_at,
            pr.source_commit_id
        ])?;
    }
    Ok(())
}

fn list_review_pull_requests(conn: &Connection, org_id: &str) -> Result<Vec<CachedReviewPr>> {
    let mut stmt = conn.prepare(
        r#"
        SELECT org_id, project_id, project_name, repository_id, repository_name,
               pull_request_id, title, created_by, creation_date, target_ref_name,
               web_url, my_vote, my_vote_label, my_is_required, is_draft, merge_status,
               ci_status, ci_context, ci_check_count, source_commit_id
        FROM review_pull_requests
        WHERE org_id = ?1
        ORDER BY creation_date DESC
        LIMIT 5000
        "#,
    )?;
    let rows = stmt.query_map([org_id], map_cached_review_pr)?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row?);
    }
    Ok(result)
}

pub(super) fn map_cached_pr(row: &rusqlite::Row<'_>) -> rusqlite::Result<CachedPr> {
    Ok(CachedPr {
        org_id: row.get(0)?,
        project_id: row.get(1)?,
        project_name: row.get(2)?,
        repository_id: row.get(3)?,
        repository_name: row.get(4)?,
        pull_request_id: row.get(5)?,
        title: row.get(6)?,
        status: row.get(7)?,
        created_by: row.get(8)?,
        created_by_id: row.get(9)?,
        creation_date: row.get(10)?,
        source_ref_name: row.get(11)?,
        target_ref_name: row.get(12)?,
        web_url: row.get(13)?,
        is_draft: row.get(14)?,
        source_commit_id: None,
    })
}

pub(super) fn map_cached_review_pr(row: &rusqlite::Row<'_>) -> rusqlite::Result<CachedReviewPr> {
    Ok(CachedReviewPr {
        org_id: row.get(0)?,
        project_id: row.get(1)?,
        project_name: row.get(2)?,
        repository_id: row.get(3)?,
        repository_name: row.get(4)?,
        pull_request_id: row.get(5)?,
        title: row.get(6)?,
        created_by: row.get(7)?,
        creation_date: row.get(8)?,
        target_ref_name: row.get(9)?,
        web_url: row.get(10)?,
        my_vote: row.get(11)?,
        my_vote_label: row.get(12)?,
        my_is_required: row.get::<_, i32>(13)? != 0,
        is_draft: row.get::<_, i32>(14)? != 0,
        merge_status: row.get(15)?,
        ci_status: row.get(16)?,
        ci_context: row.get(17)?,
        ci_check_count: row.get(18)?,
        source_commit_id: row.get(19)?,
    })
}
