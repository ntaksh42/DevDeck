//! Mirrors synced work items into the cache shared with waypoint.

use azdo_client::TeamProject;

use super::*;
use crate::shared_cache;

/// Best-effort mirror of the "all work items" result into the shared cache
/// for waypoint's benefit. DevDeck never reads this back for itself (unlike
/// PRs, this sync is not gated on the shared cache's freshness — the
/// full/delta interaction below is intricate enough that adding a read-side
/// skip here was judged not worth the risk); this is a pure write-through.
pub(super) fn write_all_work_items_to_shared_cache(
    path: Option<std::path::PathBuf>,
    org: &Organization,
    project: &TeamProject,
    items: &[CachedWorkItem],
    replace: bool,
) {
    let rows: Vec<shared_cache::SharedWorkItem> = items
        .iter()
        .map(|item| shared_cache::SharedWorkItem {
            id: item.id,
            title: item.title.clone(),
            work_item_type: item.work_item_type.clone(),
            state: item.state.clone(),
            assigned_to: item.assigned_to.clone(),
            assigned_to_unique_name: item.assigned_to_unique_name.clone(),
            changed_date: item.changed_date.clone(),
            web_url: item.web_url.clone(),
            tags: item.tags.clone(),
        })
        .collect();
    let outcome = (|| -> Result<()> {
        let mut conn = shared_cache::open_at(path)?;
        if replace {
            shared_cache::write_work_items(&mut conn, &org.name, &project.name, &rows)?;
        } else {
            shared_cache::upsert_work_items(&mut conn, &org.name, &project.name, &rows)?;
        }
        shared_cache::mark_synced(
            &conn,
            &org.name,
            &project.name,
            shared_cache::KIND_WORK_ITEMS,
            shared_cache::SYNCED_BY,
        )
    })();
    if let Err(e) = outcome {
        tracing::warn!(
            org = %org.name,
            project = %project.name,
            error = %e,
            "failed to write work items to the shared cache"
        );
    }
}
