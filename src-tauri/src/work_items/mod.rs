use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use azdo_client::{
    AdoClient, AdoError, WorkItem, WorkItemComment as AzdoWorkItemComment, WorkItemRelation,
    WorkItemUpdate,
};
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use chrono::{DateTime, Utc};
use serde_json::Value;
use tokio::sync::Mutex;
use tokio::task::JoinSet;

use crate::auth::client_for_organization;
use crate::db::{AppDatabase, CachedWorkItem, Organization, WorkItemFilters};
use crate::error::{AppError, Result};
use crate::projects::ProjectDirectory;
use crate::repos::encode_path_segment;
use crate::secrets::SecretStore;

mod branches;
mod candidates;
mod conversions;
mod follows;
mod linked_prs;
mod metadata;
mod mutations;
mod my_pull_requests;
mod query;
mod search;
mod sync;
mod sync_local_edits;
mod sync_shared;
mod types;
mod types_views;
mod view_cache;
pub use branches::{CreateWorkItemBranchInput, WorkItemBranchResult};
pub(crate) use candidates::*;
use conversions::*;
pub use linked_prs::{GetLinkedPullRequestStatusInput, LinkedPullRequestStatus};
pub(crate) use query::*;
pub(crate) use sync::*;
pub use types::*;
pub use types_views::*;
pub use view_cache::CachedWorkItemQueryResult;

#[cfg(test)]
mod tests;

const UPDATE_CANDIDATES_TTL: Duration = Duration::from_secs(60);
const UPDATE_CANDIDATES_CACHE_CAP: usize = 200;

// People recently involved in a work item, derived from its update history.
// Mention and assignee search both need them for every (debounced) keystroke,
// while the underlying updates change rarely — cache them briefly per item.
type UpdateCandidatesCache =
    Arc<Mutex<HashMap<(String, String, i64), (Instant, Vec<WorkItemAssigneeCandidate>)>>>;

#[derive(Debug, Clone)]
pub struct WorkItemService {
    db: AppDatabase,
    secrets: SecretStore,
    projects: ProjectDirectory,
    update_candidates: UpdateCandidatesCache,
    linked_prs: linked_prs::LinkedPrLookups,
}

impl WorkItemService {
    pub fn new(db: AppDatabase, secrets: SecretStore) -> Self {
        Self {
            db,
            secrets,
            projects: ProjectDirectory::new(),
            update_candidates: UpdateCandidatesCache::default(),
            linked_prs: linked_prs::LinkedPrLookups::default(),
        }
    }

    pub fn list_my(&self, input: ListMyWorkItemsInput) -> Result<Vec<WorkItemSummary>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let cached = self.db.list_my_work_items(&organization.id)?;
        // Hide only items whose snooze is still in effect; an expired deadline
        // returns the work item to the list immediately instead of waiting for
        // the sync-driven reconcile to delete the row.
        let now = Utc::now();
        let snoozed: std::collections::HashSet<String> = self
            .db
            .list_snoozed_items(&organization.id, crate::snooze::ITEM_TYPE_WORK_ITEM)?
            .into_iter()
            .filter(|row| crate::snooze::snooze_is_active(now, &row.snooze_until))
            .map(|row| row.item_key)
            .collect();
        let mut items: Vec<WorkItemSummary> = cached
            .into_iter()
            .filter(|item| !snoozed.contains(&item.id.to_string()))
            .map(cached_wi_to_summary)
            .collect();
        self.attach_pull_requests(&organization.id, &mut items)?;
        Ok(items)
    }

    pub async fn run_query(&self, input: RunWorkItemQueryInput) -> Result<Vec<WorkItemSummary>> {
        let items = self.fetch_query(&input).await?;
        self.remember_query_result(&input, &items);
        Ok(items)
    }

    async fn fetch_query(&self, input: &RunWorkItemQueryInput) -> Result<Vec<WorkItemSummary>> {
        let wiql = validate_work_item_wiql(&input.wiql)?;

        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;

        // `None` runs the query unbounded, so every matching work item is returned.
        let limit = work_item_query_limit(input.limit);
        let (ids, depths) = if is_link_wiql(wiql) {
            let links = client
                .query_work_item_links(&project.id, wiql, limit)
                .await?;
            let (ids, depth_by_id) = flatten_work_item_links(links, limit);
            (ids, Some(depth_by_id))
        } else {
            let mut ids = client.query_work_item_ids(&project.id, wiql, limit).await?;
            if let Some(limit) = limit {
                ids.truncate(limit);
            }
            (ids, None)
        };
        if ids.is_empty() {
            return Ok(Vec::new());
        }

        let extra_fields = sanitize_extra_query_fields(input.extra_fields.as_deref());
        let mut fields = WORK_ITEM_FIELDS
            .iter()
            .map(|field| field.to_string())
            .collect::<Vec<_>>();
        fields.extend(extra_fields.iter().cloned());
        let work_items = client
            .get_work_items_batch_with_relations(&project.id, ids.clone(), fields)
            .await?;

        // Active PRs are already synced org-wide for the My Reviews/PR
        // screens, so a linked work item's PR status is a local cache lookup
        // rather than an extra request per row.
        let linked_pr_ids: Vec<i64> = work_items
            .iter()
            .flat_map(|item| pull_request_ids_from_relations(&item.relations))
            .collect();
        let active_prs = self
            .db
            .active_pull_requests_by_id(&organization.id, &linked_pr_ids)
            .unwrap_or_default();
        let active_pr_ids: HashSet<i64> = active_prs
            .iter()
            .filter(|pr| !pr.is_draft)
            .map(|pr| pr.pull_request_id)
            .collect();
        let draft_pr_ids: HashSet<i64> = active_prs
            .iter()
            .filter(|pr| pr.is_draft)
            .map(|pr| pr.pull_request_id)
            .collect();

        // A view's WIQL only uses the project it runs against to resolve
        // macros such as @project; results can still span the organization.
        // Map each row back to the project it names so the Project column,
        // its web link, and follow-up commands address the right project.
        let projects_by_name: HashMap<String, (String, String)> = self
            .projects
            .list(&client, &organization.id)
            .await
            .unwrap_or_default()
            .into_iter()
            .map(|p| (p.name.to_lowercase(), (p.id, p.name)))
            .collect();

        // Preserve the query's row order (tree order for link queries).
        let mut items_by_id: HashMap<i64, WorkItem> = work_items
            .into_iter()
            .map(|work_item| (work_item.id, work_item))
            .collect();
        Ok(ids
            .into_iter()
            .filter_map(|id| items_by_id.remove(&id))
            .map(|work_item| {
                let extra = extra_work_item_fields(&work_item, &extra_fields);
                let depth = depths
                    .as_ref()
                    .and_then(|depth_by_id| depth_by_id.get(&work_item.id).copied());
                let pull_request_ids = pull_request_ids_from_relations(&work_item.relations);
                let has_active_pull_request =
                    work_item_has_active_pull_request(&work_item.relations, &active_pr_ids);
                let has_draft_pull_request =
                    work_item_has_active_pull_request(&work_item.relations, &draft_pr_ids);
                let (item_project_id, item_project_name) =
                    match string_field(&work_item, "System.TeamProject") {
                        Some(name) => projects_by_name
                            .get(&name.to_lowercase())
                            .cloned()
                            // An unknown name still beats the query's project
                            // for display; the id has no better fallback.
                            .unwrap_or_else(|| (project.id.clone(), name)),
                        None => (project.id.clone(), project.name.clone()),
                    };
                let mut summary = summarize_work_item(
                    &organization,
                    &item_project_id,
                    &item_project_name,
                    work_item,
                );
                summary.extra_fields = extra;
                summary.depth = depth;
                summary.pull_request_ids = pull_request_ids;
                summary.has_active_pull_request = has_active_pull_request;
                summary.has_draft_pull_request = has_draft_pull_request;
                summary
            })
            .collect())
    }

    pub async fn count_query(&self, input: RunWorkItemQueryInput) -> Result<usize> {
        let wiql = validate_work_item_wiql(&input.wiql)?;
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        // With a limit, fetch one extra id so the frontend can render "limit+"
        // when results overflow. Without one, the exact count is returned.
        let probe = work_item_query_limit(input.limit).map(|limit| limit + 1);
        let ids = if is_link_wiql(wiql) {
            let links = client
                .query_work_item_links(&input.project_id, wiql, probe)
                .await?;
            flatten_work_item_links(links, probe).0
        } else {
            client
                .query_work_item_ids(&input.project_id, wiql, probe)
                .await?
        };
        let now = chrono::Utc::now();
        let snoozed: std::collections::HashSet<i64> = self
            .db
            .list_snoozed_items(&organization.id, crate::snooze::ITEM_TYPE_WORK_ITEM)?
            .into_iter()
            .filter(|row| crate::snooze::snooze_is_active(now, &row.snooze_until))
            .filter_map(|row| row.item_key.parse().ok())
            .collect();
        let limit = work_item_query_limit(input.limit).unwrap_or(ids.len());
        let count = ids
            .iter()
            .take(limit)
            .filter(|id| !snoozed.contains(id))
            .count();
        let overflow = count == limit && ids.get(limit).is_some_and(|id| !snoozed.contains(id));
        Ok(count + usize::from(overflow))
    }

    pub async fn preview_links(&self, input: GetWorkItemPreviewInput) -> Result<PreviewLinks> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let raw = client
            .get_work_item_relations(&project.id, input.work_item_id)
            .await?;
        Ok(PreviewLinks {
            pull_requests: self.resolve_pull_request_links(&organization, &raw),
            attachments: extract_attachments(&raw),
            relations: self
                .resolve_preview_relations(&client, &organization, &project.name, raw, false)
                .await,
        })
    }

    pub async fn preview(&self, input: GetWorkItemPreviewInput) -> Result<WorkItemPreview> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let project = self
            .projects
            .project(&client, &organization.id, &input.project_id)
            .await?;
        let fields = preview_fields(input.custom_fields.as_deref())
            .iter()
            .map(ToString::to_string)
            .collect();
        let (work_items_result, comments_result, relations_result) = tokio::join!(
            client.get_work_items_batch(&project.id, vec![input.work_item_id], fields),
            client.list_work_item_comments(
                &project.id,
                input.work_item_id,
                WORK_ITEM_PREVIEW_COMMENT_LIMIT,
            ),
            client.get_work_item_relations(&project.id, input.work_item_id),
        );
        let work_item = work_items_result?.into_iter().next().ok_or_else(|| {
            AppError::InvalidInput(format!("work item not found: {}", input.work_item_id))
        })?;
        let comments_unavailable = comments_result.is_err();
        let comments = comments_result.unwrap_or_default();
        let relations_unavailable = relations_result.is_err();
        let raw_relations = relations_result.unwrap_or_default();

        let mut preview = summarize_work_item_preview(
            &organization,
            &project.id,
            &project.name,
            work_item,
            comments,
        );
        preview.comments_unavailable = comments_unavailable;
        preview.relations_unavailable = relations_unavailable;
        preview.pull_requests = self.resolve_pull_request_links(&organization, &raw_relations);
        preview.attachments = extract_attachments(&raw_relations);
        preview.relations = self
            .resolve_preview_relations(
                &client,
                &organization,
                &project.name,
                raw_relations,
                input.defer_relation_titles.unwrap_or(false),
            )
            .await;
        Ok(preview)
    }

    /// Extracts pull request `ArtifactLink` relations and enriches them with
    /// locally synced PR data (My Reviews, then the Active PR cache). Cache
    /// lookups are a progressive enhancement, so failures are ignored.
    fn resolve_pull_request_links(
        &self,
        organization: &Organization,
        raw_relations: &[WorkItemRelation],
    ) -> Vec<WorkItemPullRequestLink> {
        let ids = pull_request_ids_from_relations(raw_relations);
        if ids.is_empty() {
            return Vec::new();
        }
        let reviews = self
            .db
            .review_pull_requests_by_id(&organization.id, &ids)
            .unwrap_or_default();
        let active_prs = self
            .db
            .active_pull_requests_by_id(&organization.id, &ids)
            .unwrap_or_default();
        pull_request_links_from_relations(
            &organization.base_url,
            raw_relations,
            &reviews,
            &active_prs,
        )
    }

    async fn resolve_preview_relations(
        &self,
        client: &AdoClient,
        organization: &Organization,
        fallback_project_name: &str,
        raw_relations: Vec<WorkItemRelation>,
        defer_titles: bool,
    ) -> Vec<WorkItemRelationSummary> {
        let links = prioritized_relation_links(&raw_relations, MAX_PREVIEW_RELATIONS);
        if links.is_empty() {
            return Vec::new();
        }

        let ids = links.iter().map(|(_, _, id)| *id).collect::<Vec<_>>();
        let fields = vec![
            "System.Title".to_string(),
            "System.State".to_string(),
            "System.WorkItemType".to_string(),
            "System.TeamProject".to_string(),
        ];
        let related_items = if defer_titles {
            Vec::new()
        } else {
            // One linked item the user cannot see must not hide the titles of all.
            client
                .get_visible_work_items_batch_org(ids, fields)
                .await
                .unwrap_or_default()
        };

        links
            .into_iter()
            .map(|(relation_type, _, id)| {
                let item = related_items.iter().find(|item| item.id == id);
                let project_name = item
                    .and_then(|item| string_field(item, "System.TeamProject"))
                    .unwrap_or_else(|| fallback_project_name.to_string());
                WorkItemRelationSummary {
                    relation_type,
                    id,
                    title: item.and_then(|item| string_field(item, "System.Title")),
                    state: item.and_then(|item| string_field(item, "System.State")),
                    work_item_type: item.and_then(|item| string_field(item, "System.WorkItemType")),
                    web_url: Some(format!(
                        "https://dev.azure.com/{}/{}/_workitems/edit/{}",
                        organization.name,
                        encode_path_segment(&project_name),
                        id
                    )),
                }
            })
            .collect()
    }

    pub async fn list_updates(
        &self,
        input: ListWorkItemUpdatesInput,
    ) -> Result<Vec<WorkItemUpdateSummary>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let updates = client
            .list_work_item_updates(&input.project_id, input.work_item_id, 100)
            .await?;
        let mut summaries: Vec<WorkItemUpdateSummary> = updates
            .into_iter()
            .filter_map(summarize_work_item_update)
            .collect();
        summaries.sort_by_key(|summary| std::cmp::Reverse(summary.id));
        Ok(summaries)
    }

    pub async fn fetch_image(&self, input: FetchWorkItemImageInput) -> Result<WorkItemImage> {
        let url = input.url.trim();
        if url.is_empty() {
            return Err(AppError::InvalidInput("image URL is required".to_string()));
        }

        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let response = client.get_attachment_bytes(url).await?;
        if response.bytes.len() > WORK_ITEM_IMAGE_MAX_BYTES {
            return Err(AppError::InvalidInput(
                "image is too large to preview".to_string(),
            ));
        }

        let content_type = response
            .content_type
            .as_deref()
            .and_then(normalize_image_content_type)
            .or_else(|| image_content_type_from_bytes(&response.bytes))
            .or_else(|| image_content_type_from_url(url))
            .ok_or_else(|| {
                AppError::InvalidInput("attachment is not a supported preview image".to_string())
            })?;
        let encoded = BASE64_STANDARD.encode(response.bytes);
        Ok(WorkItemImage {
            data_url: format!("data:{content_type};base64,{encoded}"),
        })
    }

    fn resolve_organization(&self, id: Option<&str>) -> Result<Organization> {
        self.db.resolve_organization(id)
    }
}
