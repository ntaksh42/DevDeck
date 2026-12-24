//! Keeps work items edited or created in the app while a sync was fetching.

use std::collections::HashMap;
use std::time::Instant;

use crate::db::{AppDatabase, CachedWorkItem, LocalEdit};
use crate::error::Result;

/// Replaces the fetched copies of items edited since `started` with what the
/// edit saved: `all` gets the edited item, `my` the current My Work Items row
/// (none when the edit handed the item to someone else).
pub(super) fn keep_local_edits(
    db: &AppDatabase,
    org_id: &str,
    started: Instant,
    all: &mut Vec<CachedWorkItem>,
    my: &mut Vec<CachedWorkItem>,
) -> Result<()> {
    let edited: HashMap<i64, CachedWorkItem> = db
        .local_edits_since(org_id, started)
        .into_iter()
        .filter_map(|edit| match edit {
            LocalEdit::WorkItem(item) => Some((item.id, *item)),
            _ => None,
        })
        .collect();
    if edited.is_empty() {
        return Ok(());
    }
    my.retain(|item| !edited.contains_key(&item.id));
    my.extend(
        db.list_my_work_items(org_id)?
            .into_iter()
            .filter(|item| edited.contains_key(&item.id)),
    );
    all.retain(|item| !edited.contains_key(&item.id));
    all.extend(edited.into_values());
    Ok(())
}
