//! Last comment seen in each PR thread, for comment-reply notifications.

use std::collections::BTreeMap;

use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};

use crate::error::{AppError, Result};

use super::AppDatabase;

pub(crate) type ThreadCommentCursors = BTreeMap<i64, i64>;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum PrCommentCursor {
    Unseen,
    Legacy(i64),
    Threads(ThreadCommentCursors),
}

impl PrCommentCursor {
    pub fn recorded_threads(&self) -> Option<&ThreadCommentCursors> {
        match self {
            Self::Threads(seen) => Some(seen),
            _ => None,
        }
    }

    pub fn position(&self, thread_id: i64) -> Option<i64> {
        match self {
            Self::Unseen => None,
            Self::Legacy(seen) => Some(*seen),
            Self::Threads(seen) => Some(seen.get(&thread_id).copied().unwrap_or_default()),
        }
    }
}

pub(super) fn migrate_v36(conn: &Connection) -> Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute_batch(
        "ALTER TABLE pr_comment_seen RENAME COLUMN last_seen_comment_id TO activity_revision;
         ALTER TABLE pr_comment_seen ADD COLUMN thread_cursors_json TEXT;
         PRAGMA user_version = 36;",
    )?;
    tx.commit()?;
    Ok(())
}

impl AppDatabase {
    /// Monotonic marker for snooze baselines. The migration keeps old baselines comparable.
    pub fn get_pr_comment_activity_revision(
        &self,
        org_id: &str,
        repository_id: &str,
        pull_request_id: i64,
    ) -> Result<Option<i64>> {
        let conn = self.open()?;
        Ok(conn
            .query_row(
                "SELECT activity_revision FROM pr_comment_seen
                 WHERE organization_id = ?1 AND repository_id = ?2 AND pull_request_id = ?3
                   AND activity_revision > 0",
                params![org_id, repository_id, pull_request_id],
                |row| row.get(0),
            )
            .optional()?)
    }

    pub fn get_pr_comment_seen(
        &self,
        org_id: &str,
        repository_id: &str,
        pull_request_id: i64,
    ) -> Result<PrCommentCursor> {
        let conn = self.open()?;
        get_pr_comment_seen(&conn, org_id, repository_id, pull_request_id)
    }

    pub fn set_pr_comment_seen(
        &self,
        org_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        cursors: &ThreadCommentCursors,
    ) -> Result<()> {
        let conn = self.open()?;
        set_pr_comment_seen(&conn, org_id, repository_id, pull_request_id, cursors)
    }
}

pub(crate) fn get_pr_comment_seen(
    conn: &Connection,
    org_id: &str,
    repository_id: &str,
    pull_request_id: i64,
) -> Result<PrCommentCursor> {
    let stored: Option<(Option<String>, i64)> = conn
        .query_row(
            "SELECT thread_cursors_json, activity_revision FROM pr_comment_seen \
             WHERE organization_id = ?1 AND repository_id = ?2 AND pull_request_id = ?3",
            params![org_id, repository_id, pull_request_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    match stored {
        None => Ok(PrCommentCursor::Unseen),
        Some((None, seen)) => Ok(PrCommentCursor::Legacy(seen)),
        Some((Some(raw), _)) => serde_json::from_str(&raw)
            .map(PrCommentCursor::Threads)
            .map_err(|error| AppError::Database(format!("invalid PR comment cursor: {error}"))),
    }
}

pub(crate) fn set_pr_comment_seen(
    conn: &Connection,
    org_id: &str,
    repository_id: &str,
    pull_request_id: i64,
    cursors: &ThreadCommentCursors,
) -> Result<()> {
    let raw = serde_json::to_string(cursors).map_err(|error| {
        AppError::Database(format!("could not encode PR comment cursor: {error}"))
    })?;
    conn.execute(
        r#"
        INSERT INTO pr_comment_seen(organization_id, repository_id, pull_request_id, activity_revision, updated_at, thread_cursors_json)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6)
        ON CONFLICT(organization_id, repository_id, pull_request_id)
        DO UPDATE SET activity_revision = CASE
                          WHEN pr_comment_seen.thread_cursors_json IS NULL
                               AND excluded.activity_revision <= pr_comment_seen.activity_revision
                          THEN pr_comment_seen.activity_revision
                          WHEN pr_comment_seen.thread_cursors_json = excluded.thread_cursors_json THEN pr_comment_seen.activity_revision
                          ELSE pr_comment_seen.activity_revision + 1
                      END,
                      updated_at = excluded.updated_at, thread_cursors_json = excluded.thread_cursors_json
        "#,
        params![
            org_id,
            repository_id,
            pull_request_id,
            cursors.values().copied().max().unwrap_or_default(),
            Utc::now().to_rfc3339(),
            raw
        ],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{migrate, test_support::make_org_draft, upsert_organization};
    use super::*;

    #[test]
    fn upgrades_the_legacy_cursor_without_using_it_as_a_thread_id() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        upsert_organization(&conn, make_org_draft("org")).unwrap();
        conn.execute_batch(
            "ALTER TABLE pr_comment_seen DROP COLUMN thread_cursors_json;
             ALTER TABLE pr_comment_seen RENAME COLUMN activity_revision TO last_seen_comment_id;
             PRAGMA user_version = 35;
             INSERT INTO pr_comment_seen VALUES ('org', 'repo', 42, 12, '2026-12-02');",
        )
        .unwrap();

        migrate(&conn).unwrap();
        assert_eq!(
            get_pr_comment_seen(&conn, "org", "repo", 42).unwrap(),
            PrCommentCursor::Legacy(12)
        );
        let baseline = [(3, 1)].into();
        set_pr_comment_seen(&conn, "org", "repo", 42, &baseline).unwrap();
        assert_eq!(
            get_pr_comment_seen(&conn, "org", "repo", 42).unwrap(),
            PrCommentCursor::Threads(baseline)
        );
        let revision: i64 = conn
            .query_row("SELECT activity_revision FROM pr_comment_seen", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(revision, 12);
    }
}
