use serde_json::json;

use crate::client::AdoClient;
use crate::error::Result;

use super::types::{WorkItem, WorkItemRelation, WorkItemWithRelations};

impl AdoClient {
    pub async fn get_work_item_relations(
        &self,
        project_id: &str,
        work_item_id: i64,
    ) -> Result<Vec<WorkItemRelation>> {
        Ok(self
            .get_work_item_relations_snapshot(project_id, work_item_id)
            .await?
            .relations)
    }

    pub async fn get_work_item_relations_snapshot(
        &self,
        project_id: &str,
        work_item_id: i64,
    ) -> Result<WorkItemWithRelations> {
        let path = format!("{project_id}/_apis/wit/workitems/{work_item_id}");
        self.get_json(
            &path,
            &[("api-version", "7.1-preview"), ("$expand", "relations")],
        )
        .await
    }

    /// Adds a relation (link) to a work item via JSON Patch. `rel` is an Azure
    /// DevOps link type reference (e.g. System.LinkTypes.Related) and `url` is
    /// the related work item's REST URL.
    pub async fn add_work_item_relation(
        &self,
        project_id: &str,
        work_item_id: i64,
        rel: &str,
        url: &str,
    ) -> Result<WorkItem> {
        let path = format!("{project_id}/_apis/wit/workItems/{work_item_id}");
        let body = json!([{
            "op": "add",
            "path": "/relations/-",
            "value": { "rel": rel, "url": url }
        }]);
        self.patch_json_once(
            &path,
            &[("api-version", "7.1-preview")],
            "application/json-patch+json",
            &body,
        )
        .await
    }

    /// Adds an artifact link (branch, pull request, build…) to a work item.
    /// `name` is the link kind Azure DevOps lists under Development, e.g. "Branch".
    pub async fn add_work_item_artifact_link(
        &self,
        project_id: &str,
        work_item_id: i64,
        url: &str,
        name: &str,
    ) -> Result<WorkItem> {
        let path = format!("{project_id}/_apis/wit/workItems/{work_item_id}");
        let body = json!([{
            "op": "add",
            "path": "/relations/-",
            "value": { "rel": "ArtifactLink", "url": url, "attributes": { "name": name } }
        }]);
        self.patch_json_once(
            &path,
            &[("api-version", "7.1-preview")],
            "application/json-patch+json",
            &body,
        )
        .await
    }

    /// Removes the relation at `index` (its position in the work item's
    /// `relations` array) if the work item has the revision that supplied the index.
    pub async fn remove_work_item_relation(
        &self,
        project_id: &str,
        work_item_id: i64,
        index: usize,
        revision: i64,
    ) -> Result<WorkItem> {
        let path = format!("{project_id}/_apis/wit/workItems/{work_item_id}");
        let body = json!([
            { "op": "test", "path": "/rev", "value": revision },
            { "op": "remove", "path": format!("/relations/{index}") },
        ]);
        self.patch_json_once(
            &path,
            &[("api-version", "7.1-preview")],
            "application/json-patch+json",
            &body,
        )
        .await
    }
}
