use rusqlite::{params, Connection};

use crate::error::Result;

#[cfg(test)]
use super::util::push_in_clause;
#[cfg(test)]
use super::util::{escape_like_pattern, fts5_query};
use super::CachedWorkItem;

pub(crate) fn upsert_work_items(conn: &Connection, items: &[CachedWorkItem]) -> Result<()> {
    // Azure DevOps bumps System.ChangedDate on every revision, so it works as
    // a version stamp: rows with an unchanged date are skipped entirely and
    // the FTS update trigger never fires for them. Renaming a project is not a
    // revision of its items, so the name (also part of the link) is compared.
    let mut stmt = conn.prepare_cached(
        r#"
        INSERT INTO work_items(
            org_id, project_id, project_name, id, title,
            work_item_type, state, assigned_to, changed_date, web_url,
            assigned_to_unique_name, tags
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        ON CONFLICT(org_id, id) DO UPDATE SET
            project_id = excluded.project_id,
            project_name = excluded.project_name,
            title = excluded.title,
            work_item_type = excluded.work_item_type,
            state = excluded.state,
            assigned_to = excluded.assigned_to,
            changed_date = excluded.changed_date,
            web_url = excluded.web_url,
            assigned_to_unique_name = excluded.assigned_to_unique_name,
            tags = excluded.tags
        WHERE excluded.changed_date IS NOT work_items.changed_date
           OR excluded.project_name <> work_items.project_name
        "#,
    )?;
    for item in items {
        stmt.execute(params![
            item.org_id,
            item.project_id,
            item.project_name,
            item.id,
            item.title,
            item.work_item_type,
            item.state,
            item.assigned_to,
            item.changed_date,
            item.web_url,
            item.assigned_to_unique_name,
            item.tags
        ])?;
    }
    Ok(())
}

/// Keeps the my_work_items snapshot consistent after a single-item edit.
///
/// When `my_unique_name` is known and the item is no longer assigned to that
/// user, the row is removed so a reassignment drops out of My Work Items
/// immediately instead of lingering until the next full sync. Otherwise the
/// existing row (if any) is updated in place.
pub(crate) fn update_my_work_item_if_present(
    conn: &Connection,
    item: &CachedWorkItem,
    my_unique_name: Option<&str>,
) -> Result<()> {
    let still_mine = match (my_unique_name, item.assigned_to_unique_name.as_deref()) {
        (Some(me), Some(assignee)) => me.eq_ignore_ascii_case(assignee),
        // Unknown identity or unassigned: fall back to update-only to avoid
        // dropping a row we cannot confidently say left the snapshot.
        (None, _) => true,
        (Some(_), None) => false,
    };

    if !still_mine {
        conn.execute(
            "DELETE FROM my_work_items WHERE org_id=?1 AND id=?2",
            rusqlite::params![item.org_id, item.id],
        )?;
        return Ok(());
    }
    conn.execute(
        "UPDATE my_work_items SET title=?3, work_item_type=?4, state=?5, \
         assigned_to=?6, assigned_to_unique_name=?7, changed_date=?8, web_url=?9, tags=?10 \
         WHERE org_id=?1 AND id=?2",
        rusqlite::params![
            item.org_id,
            item.id,
            item.title,
            item.work_item_type,
            item.state,
            item.assigned_to,
            item.assigned_to_unique_name,
            item.changed_date,
            item.web_url,
            item.tags
        ],
    )?;
    Ok(())
}

#[cfg(test)]
pub(crate) fn search_work_items(
    conn: &Connection,
    org_id: &str,
    project_ids: Option<&[String]>,
    states: Option<&[String]>,
    work_item_types: Option<&[String]>,
    assigned_to: Option<&str>,
) -> Result<Vec<CachedWorkItem>> {
    // Build the WHERE clause dynamically so each multi-value filter expands to
    // an `IN (...)` list, keeping the filtering server-side (before the LIMIT).
    let mut sql = String::from(
        "SELECT org_id, project_id, project_name, id, title, \
                work_item_type, state, assigned_to, changed_date, web_url, \
                assigned_to_unique_name, tags \
         FROM work_items \
         WHERE org_id = ?1",
    );
    let mut bind: Vec<Box<dyn rusqlite::ToSql>> = vec![Box::new(org_id.to_string())];

    push_in_clause(&mut sql, &mut bind, "project_id", project_ids);
    push_in_clause(&mut sql, &mut bind, "state", states);
    push_in_clause(&mut sql, &mut bind, "work_item_type", work_item_types);
    if let Some(assigned_to) = assigned_to {
        sql.push_str(&format!(" AND assigned_to = ?{}", bind.len() + 1));
        bind.push(Box::new(assigned_to.to_string()));
    }
    sql.push_str(" ORDER BY changed_date DESC LIMIT 500");

    let mut stmt = conn.prepare(&sql)?;
    let params: Vec<&dyn rusqlite::ToSql> = bind.iter().map(|value| value.as_ref()).collect();
    let rows = stmt.query_map(params.as_slice(), map_cached_work_item)?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row?);
    }
    Ok(result)
}

#[cfg(test)]
/// Project / state / type filters of a text search. They are applied in SQL,
/// before each query's row limit: filtering afterwards would leave a project
/// empty when the most recent matches all belong to other projects.
#[derive(Default, Clone, Copy)]
pub(crate) struct WorkItemFilters<'a> {
    pub project_ids: Option<&'a [String]>,
    pub states: Option<&'a [String]>,
    pub work_item_types: Option<&'a [String]>,
}

#[cfg(test)]
const SELECT_WORK_ITEM: &str = "SELECT org_id, project_id, project_name, id, title, \
     work_item_type, state, assigned_to, changed_date, web_url, \
     assigned_to_unique_name, tags FROM work_items";

#[cfg(test)]
/// Runs `sql` (which already binds the values in `bind`) after appending the
/// filters, `ORDER BY order` and the row limit.
fn query_filtered(
    conn: &Connection,
    mut sql: String,
    mut bind: Vec<Box<dyn rusqlite::ToSql>>,
    filters: WorkItemFilters<'_>,
    order: &str,
) -> Result<Vec<CachedWorkItem>> {
    push_in_clause(&mut sql, &mut bind, "project_id", filters.project_ids);
    push_in_clause(&mut sql, &mut bind, "state", filters.states);
    push_in_clause(
        &mut sql,
        &mut bind,
        "work_item_type",
        filters.work_item_types,
    );
    sql.push_str(&format!(" ORDER BY {order} LIMIT 200"));
    let mut stmt = conn.prepare(&sql)?;
    let params: Vec<&dyn rusqlite::ToSql> = bind.iter().map(|value| value.as_ref()).collect();
    let rows = stmt.query_map(params.as_slice(), map_cached_work_item)?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row?);
    }
    Ok(result)
}

#[cfg(test)]
pub(crate) fn search_work_items_fts(
    conn: &Connection,
    org_id: &str,
    query: &str,
) -> Result<Vec<CachedWorkItem>> {
    search_work_items_text(conn, org_id, query, WorkItemFilters::default())
}

#[cfg(test)]
pub(crate) fn search_work_items_text(
    conn: &Connection,
    org_id: &str,
    query: &str,
    filters: WorkItemFilters<'_>,
) -> Result<Vec<CachedWorkItem>> {
    // Numeric queries also match work item IDs (exact match first, then prefix).
    let mut result = if !query.is_empty() && query.bytes().all(|b| b.is_ascii_digit()) {
        search_work_items_by_id_prefix(conn, org_id, query, filters)?
    } else {
        Vec::new()
    };
    let fts_query = fts5_query(query);
    if fts_query.is_empty() {
        return Ok(result);
    }
    let mut text_matches = query_filtered(
        conn,
        format!(
            "{SELECT_WORK_ITEM} WHERE org_id = ?2 AND id IN (\
             SELECT item_id FROM work_items_fts WHERE work_items_fts MATCH ?1 AND org_id = ?2)"
        ),
        vec![Box::new(fts_query), Box::new(org_id.to_string())],
        filters,
        "changed_date DESC",
    )?;
    if text_matches.is_empty() {
        // FTS tokenization cannot match substrings inside CJK text; fall back
        // to a LIKE scan so Japanese queries still find cached work items.
        text_matches = search_work_items_like(conn, org_id, query, filters)?;
    }
    if result.is_empty() {
        return Ok(text_matches);
    }
    for item in text_matches {
        if !result
            .iter()
            .any(|r| r.id == item.id && r.project_id == item.project_id)
        {
            result.push(item);
        }
    }
    // The id-prefix and text matches are each ordered by changed_date DESC, but
    // concatenating them breaks that order. Re-sort so the combined result stays
    // date-descending, matching the ordering the search palette expects.
    result.sort_by(|a, b| b.changed_date.cmp(&a.changed_date));
    Ok(result)
}

#[cfg(test)]
fn search_work_items_by_id_prefix(
    conn: &Connection,
    org_id: &str,
    digits: &str,
    filters: WorkItemFilters<'_>,
) -> Result<Vec<CachedWorkItem>> {
    query_filtered(
        conn,
        format!("{SELECT_WORK_ITEM} WHERE org_id = ?1 AND CAST(id AS TEXT) LIKE ?2"),
        vec![
            Box::new(org_id.to_string()),
            Box::new(format!("{digits}%")),
            Box::new(digits.to_string()),
        ],
        filters,
        "(CAST(id AS TEXT) = ?3) DESC, changed_date DESC",
    )
}

#[cfg(test)]
fn search_work_items_like(
    conn: &Connection,
    org_id: &str,
    query: &str,
    filters: WorkItemFilters<'_>,
) -> Result<Vec<CachedWorkItem>> {
    query_filtered(
        conn,
        format!(
            "{SELECT_WORK_ITEM} WHERE org_id = ?1 \
             AND (title LIKE ?2 ESCAPE '\\' OR work_item_type LIKE ?2 ESCAPE '\\' \
             OR assigned_to LIKE ?2 ESCAPE '\\' OR assigned_to_unique_name LIKE ?2 ESCAPE '\\')"
        ),
        vec![
            Box::new(org_id.to_string()),
            Box::new(format!("%{}%", escape_like_pattern(query))),
        ],
        filters,
        "changed_date DESC",
    )
}

pub(crate) fn upsert_my_work_items(conn: &Connection, items: &[CachedWorkItem]) -> Result<()> {
    let mut stmt = conn.prepare_cached(
        r#"
        INSERT OR REPLACE INTO my_work_items(
            org_id, project_id, project_name, id, title,
            work_item_type, state, assigned_to, changed_date, web_url,
            assigned_to_unique_name, tags
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        "#,
    )?;
    for item in items {
        stmt.execute(params![
            item.org_id,
            item.project_id,
            item.project_name,
            item.id,
            item.title,
            item.work_item_type,
            item.state,
            item.assigned_to,
            item.changed_date,
            item.web_url,
            item.assigned_to_unique_name,
            item.tags
        ])?;
    }
    Ok(())
}

pub(crate) fn list_my_work_items(conn: &Connection, org_id: &str) -> Result<Vec<CachedWorkItem>> {
    let mut stmt = conn.prepare(
        r#"
        SELECT org_id, project_id, project_name, id, title,
               work_item_type, state, assigned_to, changed_date, web_url,
               assigned_to_unique_name, tags
        FROM my_work_items
        WHERE org_id = ?1
        ORDER BY changed_date DESC
        "#,
    )?;
    let rows = stmt.query_map(params![org_id], map_cached_work_item)?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row?);
    }
    Ok(result)
}

fn map_cached_work_item(row: &rusqlite::Row<'_>) -> rusqlite::Result<CachedWorkItem> {
    Ok(CachedWorkItem {
        org_id: row.get(0)?,
        project_id: row.get(1)?,
        project_name: row.get(2)?,
        id: row.get(3)?,
        title: row.get(4)?,
        work_item_type: row.get(5)?,
        state: row.get(6)?,
        assigned_to: row.get(7)?,
        changed_date: row.get(8)?,
        web_url: row.get(9)?,
        assigned_to_unique_name: row.get(10)?,
        tags: row.get(11)?,
    })
}
