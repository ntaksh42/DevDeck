//! Drops cached rows of projects that are no longer listed (deleted, or access
//! was removed). The syncs replace rows project by project, so nothing else
//! would ever remove them.

use rusqlite::params;

use crate::error::{AppError, Result};

use super::AppDatabase;

pub(crate) const PULL_REQUEST_TABLES: [&str; 2] = ["pull_requests", "review_pull_requests"];
pub(crate) const WORK_ITEM_TABLES: [&str; 2] = ["work_items", "my_work_items"];

impl AppDatabase {
    /// `project_ids` is the complete project list of the organization. An empty
    /// list is more likely a permission problem than an organization without
    /// projects, so it drops nothing.
    pub(crate) fn drop_rows_of_other_projects(
        &self,
        org_id: &str,
        tables: [&str; 2],
        project_ids: &[&str],
    ) -> Result<()> {
        if project_ids.is_empty() {
            return Ok(());
        }
        let ids =
            serde_json::to_string(project_ids).map_err(|e| AppError::Database(e.to_string()))?;
        let conn = self.open()?;
        let tx = conn.unchecked_transaction()?;
        for table in tables {
            tx.execute(
                &format!(
                    "DELETE FROM {table} WHERE org_id = ?1
                     AND project_id NOT IN (SELECT value FROM json_each(?2))"
                ),
                params![org_id, ids],
            )?;
        }
        super::diff_cache::prune_closed(&tx, org_id)?;
        tx.commit()?;
        Ok(())
    }
}
