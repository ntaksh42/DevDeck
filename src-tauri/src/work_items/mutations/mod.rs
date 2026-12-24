//! Write operations over the work item IPC surface: adding/deleting comments,
//! patching fields on a single item, and the bulk state/assignee/priority
//! changes. Each keeps the local cache in sync after a successful write, and the
//! bulk operations re-check read-only mode between iterations. When read-only
//! mode stops a run partway, the remaining items are reported as failures rather
//! than being silently dropped, so the frontend can notify the user.

mod comments;
mod create;

use std::collections::HashMap;
use std::future::Future;
use std::sync::Mutex;

use azdo_client::{AdoClient, TeamProject, WorkItem};
use futures_util::{stream, StreamExt};

use crate::auth::client_for_organization;
use crate::db::{CachedWorkItem, Organization};
use crate::error::{AppError, Result};
use crate::settings::SettingsService;

use super::{
    work_item_to_cached, AssignWorkItemsInput, BulkWorkItemResult, SetWorkItemsPriorityInput,
    SetWorkItemsStateInput, SetWorkItemsTagsInput, WorkItemService,
};

/// Updates of a bulk change sent at a time: half of what the client allows, so
/// that a long run leaves room for the rest of the app.
const BULK_PARALLEL: usize = 4;

impl WorkItemService {
    pub async fn set_items_state(
        &self,
        input: SetWorkItemsStateInput,
    ) -> Result<Vec<BulkWorkItemResult>> {
        let state = input.state.trim().to_string();
        if state.is_empty() {
            return Err(AppError::InvalidInput("state is required".to_string()));
        }
        if input.work_item_ids.is_empty() {
            return Ok(Vec::new());
        }
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;

        let update = |id| {
            let request = client.update_work_item_state(&project.id, id, &state);
            async move { request.await.map_err(|e| e.to_string()) }
        };
        Ok(self
            .update_each(
                &organization,
                &project,
                input.work_item_ids,
                "set_items_state",
                update,
            )
            .await)
    }

    /// Sends one update per work item, a few at a time, and reports them in the
    /// order given. Read-only mode is checked before each one is sent; once it
    /// is on, everything not sent yet is reported as failed.
    async fn update_each<F, U>(
        &self,
        organization: &Organization,
        project: &TeamProject,
        ids: Vec<i64>,
        context: &str,
        update: F,
    ) -> Vec<BulkWorkItemResult>
    where
        F: Fn(i64) -> U,
        U: Future<Output = std::result::Result<WorkItem, String>>,
    {
        let stopped = Mutex::new(None::<String>);
        let (stopped, update) = (&stopped, &update);
        let answers: Vec<_> = stream::iter(ids)
            .map(|id| async move {
                {
                    let mut stopped = stopped.lock().unwrap_or_else(|e| e.into_inner());
                    if stopped.is_none() {
                        *stopped = self.ensure_write_enabled().err().map(|e| e.to_string());
                    }
                    if let Some(message) = stopped.as_ref() {
                        return (id, Err(message.clone()));
                    }
                }
                (id, update(id).await)
            })
            .buffered(BULK_PARALLEL)
            .collect()
            .await;
        let mut updated = Vec::new();
        let results = answers
            .into_iter()
            .map(|(id, answer)| BulkWorkItemResult {
                id,
                error: match answer {
                    Ok(wi) => {
                        updated.push(work_item_to_cached(
                            organization,
                            &project.id,
                            &project.name,
                            &wi,
                        ));
                        None
                    }
                    Err(message) => Some(message),
                },
            })
            .collect();
        self.apply_bulk_cache_updates(&updated, organization, context);
        results
    }

    /// Reflects the successful subset of a bulk operation into the local cache
    /// in one connection/transaction so large batches do not pay the per-item
    /// connection and implicit-transaction overhead.
    fn apply_bulk_cache_updates(
        &self,
        items: &[CachedWorkItem],
        organization: &Organization,
        context: &str,
    ) {
        if let Err(e) = self.db.apply_work_item_updates(
            items,
            organization.authenticated_user_unique_name.as_deref(),
        ) {
            tracing::warn!(error = %e, context, "failed to update work item cache after bulk update");
        }
    }

    /// Re-checks read-only mode between bulk iterations so toggling it mid-run
    /// stops further writes instead of letting the loop finish.
    fn ensure_write_enabled(&self) -> Result<()> {
        if SettingsService::new(self.db.clone())
            .get()?
            .read_only_validation_mode_enabled
        {
            return Err(AppError::InvalidInput(
                "Read-only validation mode is enabled. Disable it in Settings to write to Azure DevOps."
                    .to_string(),
            ));
        }
        Ok(())
    }

    pub async fn assign_items(
        &self,
        input: AssignWorkItemsInput,
    ) -> Result<Vec<BulkWorkItemResult>> {
        let assigned_to = input.assigned_to.trim().to_string();
        if assigned_to.is_empty() {
            return Err(AppError::InvalidInput("assignee is required".to_string()));
        }
        if input.work_item_ids.is_empty() {
            return Ok(Vec::new());
        }
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;

        let update = |id| {
            let request = client.update_work_item_assigned_to(&project.id, id, &assigned_to);
            async move { request.await.map_err(|e| e.to_string()) }
        };
        Ok(self
            .update_each(
                &organization,
                &project,
                input.work_item_ids,
                "assign_items",
                update,
            )
            .await)
    }

    pub async fn set_items_priority(
        &self,
        input: SetWorkItemsPriorityInput,
    ) -> Result<Vec<BulkWorkItemResult>> {
        if input.priority <= 0 {
            return Err(AppError::InvalidInput(
                "priority must be positive".to_string(),
            ));
        }
        if input.work_item_ids.is_empty() {
            return Ok(Vec::new());
        }
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;

        let update = |id| {
            let request = client.update_work_item_priority(&project.id, id, input.priority);
            async move { request.await.map_err(|e| e.to_string()) }
        };
        Ok(self
            .update_each(
                &organization,
                &project,
                input.work_item_ids,
                "set_items_priority",
                update,
            )
            .await)
    }

    /// Adds and/or removes `System.Tags` across many work items. Tags are a
    /// single ';'-joined field, so the current tags are read first and merged
    /// (case-insensitive add/remove) rather than overwritten (issue #448).
    pub async fn set_items_tags(
        &self,
        input: SetWorkItemsTagsInput,
    ) -> Result<Vec<BulkWorkItemResult>> {
        let add = normalize_tags(&input.add_tags);
        let remove = normalize_tags(&input.remove_tags);
        if add.is_empty() && remove.is_empty() {
            return Err(AppError::InvalidInput(
                "at least one tag to add or remove is required".to_string(),
            ));
        }
        if input.work_item_ids.is_empty() {
            return Ok(Vec::new());
        }
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;

        self.apply_tag_updates(
            &client,
            &organization,
            &project,
            input.work_item_ids,
            &add,
            &remove,
        )
        .await
    }

    async fn apply_tag_updates(
        &self,
        client: &AdoClient,
        organization: &Organization,
        project: &TeamProject,
        work_item_ids: Vec<i64>,
        add: &[String],
        remove: &[String],
    ) -> Result<Vec<BulkWorkItemResult>> {
        let existing = client
            .get_work_items_batch(
                &project.id,
                work_item_ids.clone(),
                vec!["System.Tags".to_string()],
            )
            .await?;
        let mut current_tags = HashMap::new();
        for wi in existing {
            let Some(revision) = wi.rev else { continue };
            let tags = wi
                .fields
                .get("System.Tags")
                .and_then(|value| value.as_str())
                .map(split_tags)
                .unwrap_or_default();
            current_tags.insert(wi.id, (revision, tags));
        }
        let remove_lower: std::collections::HashSet<String> =
            remove.iter().map(|tag| tag.to_lowercase()).collect();

        let mut updates = HashMap::new();
        for (id, (revision, mut tags)) in current_tags {
            tags.retain(|tag| !remove_lower.contains(&tag.to_lowercase()));
            for tag in add {
                if !tags
                    .iter()
                    .any(|existing| existing.eq_ignore_ascii_case(tag))
                {
                    tags.push(tag.clone());
                }
            }
            updates.insert(id, (revision, tags.join("; ")));
        }
        let updates = &updates;
        let update = |id| async move {
            let Some((revision, tags)) = updates.get(&id) else {
                return Err("Could not read the work item's current tags and revision.".into());
            };
            client
                .update_work_item_tags_at_revision(&project.id, id, tags, *revision)
                .await
                .map_err(|e| e.to_string())
        };
        Ok(self
            .update_each(
                organization,
                project,
                work_item_ids,
                "set_items_tags",
                update,
            )
            .await)
    }
}

#[cfg(test)]
mod bulk_tests;
#[cfg(test)]
mod tags_tests;

/// Splits a `System.Tags` field value ("a; b; c") into trimmed, non-empty tags.
fn split_tags(raw: &str) -> Vec<String> {
    raw.split(';')
        .map(|tag| tag.trim().to_string())
        .filter(|tag| !tag.is_empty())
        .collect()
}

/// Trims, drops empties, and de-duplicates (case-insensitively) a tag list.
fn normalize_tags(tags: &[String]) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut result = Vec::new();
    for tag in tags {
        let trimmed = tag.trim();
        if trimmed.is_empty() {
            continue;
        }
        if seen.insert(trimmed.to_lowercase()) {
            result.push(trimmed.to_string());
        }
    }
    result
}
