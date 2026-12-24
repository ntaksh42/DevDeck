//! Which pull requests the items in My Work Items link to. The sync reads the
//! links only for items that changed since they were last read: adding a link is
//! a revision, so it moves `System.ChangedDate`.

use std::collections::HashSet;

use azdo_client::AdoClient;

use crate::db::AppDatabase;
use crate::error::Result;

use super::{pull_request_ids_from_relations, WorkItemService, WorkItemSummary};

impl WorkItemService {
    pub(super) fn attach_pull_requests(
        &self,
        org_id: &str,
        items: &mut [WorkItemSummary],
    ) -> Result<()> {
        let mut links = self.db.list_work_item_pull_requests(org_id)?;
        if links.values().all(|(_, ids)| ids.is_empty()) {
            return Ok(());
        }
        let linked: Vec<i64> = links.values().flat_map(|(_, ids)| ids).copied().collect();
        let active = self
            .db
            .active_pull_requests_by_id(org_id, &linked)
            .unwrap_or_default();
        let ids_of = |draft: bool| -> HashSet<i64> {
            active
                .iter()
                .filter(|pr| pr.is_draft == draft)
                .map(|pr| pr.pull_request_id)
                .collect()
        };
        let (open, draft) = (ids_of(false), ids_of(true));
        for item in items {
            let Some((_, ids)) = links.remove(&item.id) else {
                continue;
            };
            item.has_active_pull_request = ids.iter().any(|id| open.contains(id));
            item.has_draft_pull_request = ids.iter().any(|id| draft.contains(id));
            item.pull_request_ids = ids;
        }
        Ok(())
    }
}

/// Marks on the rows are an extra: a failure is logged and the sync goes on.
pub(super) async fn refresh(
    db: &AppDatabase,
    client: &AdoClient,
    org_id: &str,
    items: &[(i64, Option<String>)],
) {
    if let Err(error) = refresh_my_pull_requests(db, client, org_id, items).await {
        tracing::warn!(org = org_id, %error, "failed to read linked pull requests");
    }
}

/// `items` are `(id, changed date)` of the synced My Work Items rows. A failure
/// keeps what was known; those items are tried again on the next sync.
async fn refresh_my_pull_requests(
    db: &AppDatabase,
    client: &AdoClient,
    org_id: &str,
    items: &[(i64, Option<String>)],
) -> Result<()> {
    let known = db.list_work_item_pull_requests(org_id)?;
    let stale: Vec<(i64, Option<String>)> = items
        .iter()
        .filter(|(id, changed)| known.get(id).map(|(seen, _)| seen) != Some(changed))
        .cloned()
        .collect();
    // Saving also drops the rows of items that left My Work Items.
    if stale.is_empty() && known.len() <= items.len() {
        return Ok(());
    }
    let ids: Vec<i64> = stale.iter().map(|(id, _)| *id).collect();
    let work_items = if ids.is_empty() {
        Vec::new()
    } else {
        client.get_work_item_relations_batch_org(&ids).await?
    };
    let rows: Vec<(i64, Option<String>, Vec<i64>)> = work_items
        .iter()
        .filter_map(|work_item| {
            let (id, changed) = stale.iter().find(|(id, _)| *id == work_item.id)?;
            let pull_requests = pull_request_ids_from_relations(&work_item.relations);
            Some((*id, changed.clone(), pull_requests))
        })
        .collect();
    db.save_work_item_pull_requests(org_id, &rows)
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::super::tests::test_client;
    use super::*;

    #[tokio::test]
    async fn links_are_read_once_per_revision() {
        let directory = tempfile::tempdir().unwrap();
        let db = AppDatabase::new(directory.path().join("test.sqlite3"));
        db.initialize().unwrap();
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/_apis/wit/workitemsbatch"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"value": [{
                "id": 7, "fields": {}, "relations": [{
                    "rel": "ArtifactLink",
                    "url": "vstfs:///Git/PullRequestId/p%2Fr%2F42",
                    "attributes": { "name": "Pull Request" }
                }]
            }]})))
            .expect(2)
            .mount(&server)
            .await;
        let client = test_client(&server).await;

        for date in ["2026-01-01", "2026-01-01", "2026-01-02"] {
            refresh_my_pull_requests(&db, &client, "org", &[(7, Some(date.to_string()))])
                .await
                .unwrap();
        }
        let links = db.list_work_item_pull_requests("org").unwrap();
        assert_eq!(links[&7], (Some("2026-01-02".to_string()), vec![42]));

        // The item left My Work Items: its row goes without another request.
        refresh_my_pull_requests(&db, &client, "org", &[])
            .await
            .unwrap();
        assert!(db.list_work_item_pull_requests("org").unwrap().is_empty());
    }
}
