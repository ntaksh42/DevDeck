use rusqlite::Connection;

use crate::error::Result;

pub(super) fn migrate_v29(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS pr_merge_readiness (
        org_id TEXT NOT NULL,
        repository_id TEXT NOT NULL,
        pull_request_id INTEGER NOT NULL,
        ready INTEGER NOT NULL DEFAULT 0,
        notified INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (org_id, repository_id, pull_request_id)
    ); PRAGMA user_version = 29;",
    )?;
    Ok(())
}
