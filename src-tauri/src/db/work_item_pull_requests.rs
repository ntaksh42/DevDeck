//! Pull requests linked to the items in My Work Items, with the revision
//! (`System.ChangedDate`) the links were read at.

use std::collections::HashMap;

use rusqlite::{params, Connection};

use crate::error::Result;

use super::AppDatabase;

/// Work item id -> (changed date the links were read at, pull request ids).
pub(crate) type WorkItemPullRequests = HashMap<i64, (Option<String>, Vec<i64>)>;

pub(super) fn migrate_v39(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS work_item_pull_requests(
            org_id            TEXT NOT NULL,
            work_item_id      INTEGER NOT NULL,
            changed_date      TEXT,
            pull_request_ids  TEXT NOT NULL,
            PRIMARY KEY (org_id, work_item_id)
        );
        PRAGMA user_version = 39;",
    )?;
    Ok(())
}

impl AppDatabase {
    pub(crate) fn list_work_item_pull_requests(
        &self,
        org_id: &str,
    ) -> Result<WorkItemPullRequests> {
        let conn = self.open()?;
        let mut stmt = conn.prepare(
            "SELECT work_item_id, changed_date, pull_request_ids
             FROM work_item_pull_requests WHERE org_id = ?1",
        )?;
        let rows = stmt.query_map(params![org_id], |row| {
            let ids: String = row.get(2)?;
            let ids = ids.split(',').filter_map(|id| id.parse().ok()).collect();
            Ok((row.get(0)?, (row.get(1)?, ids)))
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Saves the rows and drops those of items that left My Work Items.
    pub(crate) fn save_work_item_pull_requests(
        &self,
        org_id: &str,
        rows: &[(i64, Option<String>, Vec<i64>)],
    ) -> Result<()> {
        let conn = self.open()?;
        let tx = conn.unchecked_transaction()?;
        tx.execute(
            "DELETE FROM work_item_pull_requests WHERE org_id = ?1 AND work_item_id NOT IN
             (SELECT id FROM my_work_items WHERE org_id = ?1)",
            params![org_id],
        )?;
        let mut upsert = tx.prepare_cached(
            "INSERT OR REPLACE INTO work_item_pull_requests
             (org_id, work_item_id, changed_date, pull_request_ids) VALUES (?1, ?2, ?3, ?4)",
        )?;
        for (id, changed_date, pull_request_ids) in rows {
            let ids: Vec<String> = pull_request_ids.iter().map(ToString::to_string).collect();
            upsert.execute(params![org_id, id, changed_date, ids.join(",")])?;
        }
        drop(upsert);
        tx.commit()?;
        Ok(())
    }
}
