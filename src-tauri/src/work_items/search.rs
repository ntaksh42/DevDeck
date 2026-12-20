use super::*;

impl WorkItemService {
    pub async fn list_projects(
        &self,
        input: ListWorkItemProjectsInput,
    ) -> Result<Vec<WorkItemProjectOption>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let mut projects = self
            .projects
            .list(&client, &organization.id)
            .await?
            .into_iter()
            .map(|project| WorkItemProjectOption {
                project_id: project.id,
                project_name: project.name,
            })
            .collect::<Vec<_>>();
        projects.sort_by(|a, b| a.project_name.cmp(&b.project_name));
        Ok(projects)
    }

    pub fn search(&self, input: SearchWorkItemsInput) -> Result<Vec<WorkItemSummary>> {
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let query = input.query.unwrap_or_default().trim().to_ascii_lowercase();
        let states = normalize_filter_set(input.states);
        let work_item_types = normalize_filter_set(input.work_item_types);
        let project_ids = normalize_filter_set(input.project_ids);

        let cached = if query.is_empty() {
            self.db.search_work_items(
                &organization.id,
                project_ids.as_deref(),
                states.as_deref(),
                work_item_types.as_deref(),
                None,
            )?
        } else {
            // Filters run in SQL before the result cap, so a match is not lost
            // behind 200 unrelated hits.
            self.db.search_work_items_text(
                &organization.id,
                &query,
                WorkItemFilters {
                    project_ids: project_ids.as_deref(),
                    states: states.as_deref(),
                    work_item_types: work_item_types.as_deref(),
                },
            )?
        };

        Ok(cached.into_iter().map(cached_wi_to_summary).collect())
    }

    /// Type, title and state of specific work items, in the order asked for.
    /// Items that were deleted or are not visible are left out.
    pub async fn summaries(
        &self,
        input: GetWorkItemSummariesInput,
    ) -> Result<Vec<WorkItemSummary>> {
        if input.ids.is_empty() {
            return Ok(Vec::new());
        }
        let organization = self.resolve_organization(input.organization_id.as_deref())?;
        let client = client_for_organization(&organization, &self.secrets)?;
        let work_items = client
            .get_visible_work_items_batch_org(
                input.ids.clone(),
                WORK_ITEM_FIELDS.iter().map(|s| s.to_string()).collect(),
            )
            .await?;
        let mut items = self.org_summaries(&client, &organization, work_items).await;
        items.sort_by_key(|item| input.ids.iter().position(|id| *id == item.id));
        Ok(items)
    }

    pub(crate) async fn search_palette(
        &self,
        org_id: &str,
        query: &str,
        limit: usize,
    ) -> Result<Vec<WorkItemSummary>> {
        let organization = self.resolve_organization(Some(org_id))?;
        let client = client_for_organization(&organization, &self.secrets)?;
        self.search_palette_with_client(&client, &organization, query, limit)
            .await
    }

    pub(crate) async fn search_palette_with_client(
        &self,
        client: &AdoClient,
        organization: &Organization,
        query: &str,
        limit: usize,
    ) -> Result<Vec<WorkItemSummary>> {
        let query = query.trim();
        if query.is_empty() {
            return Ok(Vec::new());
        }
        // Only bare digits are an id: "-5" or "+5" is text to search for.
        let id = Some(query)
            .filter(|q| q.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|q| q.parse::<i32>().ok());
        let work_items = if let Some(id) = id {
            client
                .get_work_item_org(i64::from(id), WORK_ITEM_FIELDS)
                .await?
                .into_iter()
                .collect()
        } else {
            // WIQL string literals escape apostrophes by doubling them.
            let title = query.replace('\'', "''");
            let wiql = format!("SELECT [System.Id] FROM WorkItems WHERE [System.Title] CONTAINS '{title}' ORDER BY [System.ChangedDate] DESC");
            let ids = client
                .query_work_item_ids_org(&wiql, Some(limit + 1))
                .await?;
            client
                .get_work_items_batch_org(
                    ids,
                    WORK_ITEM_FIELDS.iter().map(|s| s.to_string()).collect(),
                )
                .await?
        };
        if work_items.is_empty() {
            return Ok(Vec::new());
        }
        Ok(self.org_summaries(client, organization, work_items).await)
    }

    /// Summaries of items that may belong to any project of the organization.
    async fn org_summaries(
        &self,
        client: &AdoClient,
        organization: &Organization,
        work_items: Vec<WorkItem>,
    ) -> Vec<WorkItemSummary> {
        let projects = self
            .projects
            .list(client, &organization.id)
            .await
            .unwrap_or_default();
        work_items
            .into_iter()
            .filter_map(|wi| {
                let project_name = string_field(&wi, "System.TeamProject")?;
                let project_id = projects
                    .iter()
                    .find(|p| p.name.eq_ignore_ascii_case(&project_name))
                    .map(|p| p.id.as_str())
                    .unwrap_or(&project_name);
                Some(cached_wi_to_summary(work_item_to_cached(
                    organization,
                    project_id,
                    &project_name,
                    &wi,
                )))
            })
            .collect()
    }
}
