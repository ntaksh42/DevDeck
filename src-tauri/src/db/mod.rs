use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use rusqlite::Connection;

use crate::error::Result;

mod action_inbox;
mod authored_reviews;
pub(crate) mod diff_cache;
mod home_bot;
mod inbox_comment_cursor;
mod inbox_insight;
mod inbox_item_identity;
mod inbox_pipelines;
mod inbox_refs;
mod inbox_threads;
mod local_edits;
mod merge_readiness;
mod migrate;
mod migrate_early;
mod organizations;
mod pr_comment_seen;
mod project_prune;
mod prs;
mod prs_closed;
mod prs_linked;
mod reply_reminders;
mod search_fts;
mod settings;
mod settings_kv;
mod snooze;
mod sync_state;
mod util;
mod work_item_follows;
mod work_item_pull_requests;
mod work_item_view_cache;
mod work_items;
mod work_items_query;

#[cfg(test)]
mod test_support;
#[cfg(test)]
mod tests_action_inbox;
#[cfg(test)]
mod tests_cache_retention;
#[cfg(test)]
mod tests_inbox_pipelines;
#[cfg(test)]
mod tests_inbox_threads;
#[cfg(test)]
mod tests_migrations;
#[cfg(test)]
mod tests_misc;
#[cfg(test)]
mod tests_prs;
#[cfg(test)]
mod tests_reply_reminders;
#[cfg(test)]
mod tests_search_fts;
#[cfg(test)]
mod tests_work_item_follows;
#[cfg(test)]
mod tests_work_item_projects;
#[cfg(test)]
mod tests_work_item_search;
#[cfg(test)]
mod tests_work_items;

pub use action_inbox::*;
pub use inbox_insight::{InboxInsight, InsightEvidence, PR_INSIGHT_KINDS, WI_INSIGHT_KINDS};
pub use inbox_pipelines::*;
pub use inbox_refs::*;
pub use migrate::migrate;
pub use organizations::*;
pub use prs::*;
pub use prs_closed::CachedPrKey;
pub use reply_reminders::*;
pub use search_fts::*;
pub use settings::*;
pub use sync_state::*;
pub use work_item_follows::*;
pub use work_items::*;

pub(crate) use local_edits::LocalEdit;
pub(crate) use pr_comment_seen::{PrCommentCursor, ThreadCommentCursors};
pub(crate) use project_prune::{PULL_REQUEST_TABLES, WORK_ITEM_TABLES};
pub(crate) use work_items_query::*;

pub(crate) const SCHEMA_VERSION: i64 = 43;

// ── AppDatabase ───────────────────────────────────────────────────────────────

#[derive(Debug, Clone)]
pub struct AppDatabase {
    path: PathBuf,
    /// Set once WAL has been confirmed for this file. The journal mode is
    /// stored in the database file, so later opens skip the pragma.
    wal_ready: Arc<AtomicBool>,
    local_edits: Arc<local_edits::LocalEdits>,
}

impl AppDatabase {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            wal_ready: Arc::new(AtomicBool::new(false)),
            local_edits: Arc::default(),
        }
    }

    /// The folder holding the database file, where other app-private files
    /// live too.
    pub(crate) fn data_dir(&self) -> &Path {
        self.path.parent().unwrap_or(Path::new("."))
    }

    /// Identifies this database file, for process-wide caches that must not
    /// leak between databases (e.g. separate test databases).
    pub(crate) fn cache_key(&self) -> String {
        self.path.display().to_string()
    }

    pub fn initialize(&self) -> Result<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let conn = self.open()?;
        migrate(&conn)?;
        let _ = diff_cache::expire(&conn);
        Ok(())
    }

    pub fn open(&self) -> Result<Connection> {
        let conn = Connection::open(&self.path)?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "recursive_triggers", "ON")?;
        // Wait instead of failing with SQLITE_BUSY when a sync write overlaps
        // a UI read; NORMAL is durable enough under WAL and much faster.
        conn.busy_timeout(std::time::Duration::from_secs(3))?;
        // Ensure WAL is applied, not just on first-run migration, so a
        // pre-existing non-WAL DB is upgraded rather than left on a rollback
        // journal where synchronous=NORMAL weakens crash durability. The mode
        // persists in the file, so confirm it once per process, not per open.
        if !self.wal_ready.load(Ordering::Relaxed) {
            let mode: String =
                conn.pragma_update_and_check(None, "journal_mode", "WAL", |row| row.get(0))?;
            if mode.eq_ignore_ascii_case("wal") {
                self.wal_ready.store(true, Ordering::Relaxed);
                conn.pragma_update(None, "synchronous", "NORMAL")?;
            } else {
                tracing::warn!(journal_mode = %mode, "SQLite did not enter WAL mode; keeping default synchronous setting");
            }
        } else {
            conn.pragma_update(None, "synchronous", "NORMAL")?;
        }
        Ok(conn)
    }
}

fn table_exists(conn: &Connection, table: &str) -> Result<bool> {
    let count: i64 = conn.query_row(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
        [table],
        |row| row.get(0),
    )?;
    Ok(count > 0)
}

fn table_column_exists(conn: &Connection, table: &str, column: &str) -> Result<bool> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let columns = stmt.query_map([], |row| row.get::<_, String>(1))?;
    for name in columns {
        if name? == column {
            return Ok(true);
        }
    }
    Ok(false)
}
