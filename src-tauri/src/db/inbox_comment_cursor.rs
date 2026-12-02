use rusqlite::{params, Connection, OptionalExtension};

use crate::error::{AppError, Result};

use super::{AppDatabase, ThreadCommentCursors};

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum InboxPrCommentCursor {
    Unseen,
    Legacy(i64),
    Threads(ThreadCommentCursors),
}

impl AppDatabase {
    pub fn get_inbox_comment_cursor(
        &self,
        organization_id: &str,
        repository_id: &str,
        pull_request_id: i64,
    ) -> Result<InboxPrCommentCursor> {
        let conn = self.open()?;
        read_cursor(&conn, organization_id, repository_id, pull_request_id)
    }

    pub fn set_inbox_comment_cursor(
        &self,
        organization_id: &str,
        repository_id: &str,
        pull_request_id: i64,
        cursors: &ThreadCommentCursors,
    ) -> Result<()> {
        let conn = self.open()?;
        let tx = conn.unchecked_transaction()?;
        let mut merged = match read_cursor(&tx, organization_id, repository_id, pull_request_id)? {
            InboxPrCommentCursor::Threads(existing) => existing,
            _ => ThreadCommentCursors::new(),
        };
        for (&thread_id, &id) in cursors {
            merged
                .entry(thread_id)
                .and_modify(|seen| *seen = (*seen).max(id))
                .or_insert(id);
        }
        let marker = serde_json::to_string(&merged).map_err(|error| {
            AppError::Database(format!("could not encode Inbox PR cursor: {error}"))
        })?;
        tx.execute(
            "INSERT INTO action_inbox_cursor(org_id, repository_id, subject_id, last_seen_comment_id, marker)
             VALUES (?1, ?2, ?3, 0, ?4)
             ON CONFLICT(org_id, repository_id, subject_id) DO UPDATE SET marker = excluded.marker",
            params![organization_id, repository_id, pull_request_id, marker],
        )?;
        tx.commit()?;
        Ok(())
    }
}

fn read_cursor(
    conn: &Connection,
    organization_id: &str,
    repository_id: &str,
    pull_request_id: i64,
) -> Result<InboxPrCommentCursor> {
    // PR rows have a repository ID. Work item rows use the same table with an
    // empty repository ID, and retain their ChangedDate marker.
    let cursor: Option<(Option<String>, i64)> = conn
        .query_row(
            "SELECT marker, last_seen_comment_id FROM action_inbox_cursor
         WHERE org_id = ?1 AND repository_id = ?2 AND subject_id = ?3",
            params![organization_id, repository_id, pull_request_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    match cursor {
        None => Ok(InboxPrCommentCursor::Unseen),
        Some((None, seen)) => Ok(InboxPrCommentCursor::Legacy(seen)),
        Some((Some(raw), _)) => serde_json::from_str(&raw)
            .map(InboxPrCommentCursor::Threads)
            .map_err(|error| AppError::Database(format!("invalid Inbox PR cursor: {error}"))),
    }
}
