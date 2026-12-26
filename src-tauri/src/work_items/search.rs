use super::*;
use crate::search::NormalizedSearchFilters;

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
        self.summaries_with_client(&client, &organization, input)
            .await
    }

    pub(super) async fn summaries_with_client(
        &self,
        client: &AdoClient,
        organization: &Organization,
        input: GetWorkItemSummariesInput,
    ) -> Result<Vec<WorkItemSummary>> {
        let extra_fields = sanitize_extra_query_fields(input.extra_fields.as_deref());
        let fields = WORK_ITEM_FIELDS.iter().map(|s| s.to_string());
        let work_items = client
            .get_visible_work_items_batch_org(
                input.ids.clone(),
                fields.chain(extra_fields.iter().cloned()).collect(),
            )
            .await?;
        let mut extra: HashMap<i64, Vec<WorkItemCustomField>> = work_items
            .iter()
            .map(|wi| (wi.id, extra_work_item_fields(wi, &extra_fields)))
            .collect();
        let mut items = self.org_summaries(client, organization, work_items).await;
        for item in &mut items {
            item.extra_fields = extra.remove(&item.id).unwrap_or_default();
        }
        items.sort_by_key(|item| input.ids.iter().position(|id| *id == item.id));
        Ok(items)
    }

    pub(crate) async fn search_with_filters(
        &self,
        org_id: &str,
        query: &str,
        limit: usize,
        filters: &NormalizedSearchFilters,
    ) -> Result<Vec<WorkItemSummary>> {
        if !filters.has_item_filters() {
            return self.search_palette(org_id, query, limit).await;
        }
        let organization = self.resolve_organization(Some(org_id))?;
        let client = client_for_organization(&organization, &self.secrets)?;
        self.search_with_filters_and_client(&client, &organization, query, limit, filters)
            .await
    }

    pub(crate) async fn search_with_filters_and_client(
        &self,
        client: &AdoClient,
        organization: &Organization,
        query: &str,
        limit: usize,
        filters: &NormalizedSearchFilters,
    ) -> Result<Vec<WorkItemSummary>> {
        let query = query.trim();
        let id = Some(query)
            .filter(|q| !q.is_empty() && q.bytes().all(|b| b.is_ascii_digit()))
            .and_then(|q| q.parse::<i32>().ok());
        let work_items = if let Some(id) = id {
            client
                .get_work_item_org(i64::from(id), WORK_ITEM_FIELDS)
                .await?
                .into_iter()
                .collect()
        } else {
            let wiql = build_filtered_wiql(query, filters);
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
        let rows = self.org_summaries(client, organization, work_items).await;
        if id.is_some() {
            Ok(rows
                .into_iter()
                .filter(|row| matches_wi_filters(row, filters))
                .collect())
        } else {
            Ok(rows)
        }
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

fn escape_wiql(value: &str) -> String {
    value.replace('\'', "''")
}

fn build_filtered_wiql(query: &str, filters: &NormalizedSearchFilters) -> String {
    let mut clauses = Vec::new();
    if !query.is_empty() {
        clauses.push(format!("[System.Title] CONTAINS '{}'", escape_wiql(query)));
    }
    if let Some(project) = filters.project_name.as_deref() {
        clauses.push(format!("[System.TeamProject] = '{}'", escape_wiql(project)));
    }
    if let Some(state) = filters.wi_state.as_deref() {
        clauses.push(format!("[System.State] = '{}'", escape_wiql(state)));
    }
    if let Some(author) = filters.created_by.as_deref() {
        clauses.push(format!(
            "[System.CreatedBy] CONTAINS '{}'",
            escape_wiql(author)
        ));
    }
    if let Some(from) = filters.from_date.as_deref() {
        clauses.push(format!("[System.CreatedDate] >= '{from}'"));
    }
    if let Some(to) = filters.to_date.as_deref() {
        clauses.push(format!("[System.CreatedDate] <= '{to}T23:59:59Z'"));
    }
    let where_clause = if clauses.is_empty() {
        String::new()
    } else {
        format!(" WHERE {}", clauses.join(" AND "))
    };
    format!("SELECT [System.Id] FROM WorkItems{where_clause} ORDER BY [System.ChangedDate] DESC")
}

fn matches_wi_filters(row: &WorkItemSummary, filters: &NormalizedSearchFilters) -> bool {
    if let Some(project) = filters.project_name.as_deref() {
        if !row.project_name.eq_ignore_ascii_case(project) {
            return false;
        }
    }
    if let Some(state) = filters.wi_state.as_deref() {
        if !row
            .state
            .as_deref()
            .is_some_and(|value| value.eq_ignore_ascii_case(state))
        {
            return false;
        }
    }
    let day = row
        .changed_date
        .as_deref()
        .and_then(|value| value.get(..10));
    if let (Some(from), Some(day)) = (filters.from_date.as_deref(), day) {
        if day < from {
            return false;
        }
    }
    if let (Some(to), Some(day)) = (filters.to_date.as_deref(), day) {
        if day > to {
            return false;
        }
    }
    true
}
