use rusqlite::{params_from_iter, types::Value, Connection};

use crate::error::Result;

use super::{AppDatabase, CachedPr, CachedWorkItem};

#[derive(Debug, Clone, Default)]
pub struct LocalSearchFilters {
    pub project_name: Option<String>,
    pub pr_statuses: Vec<String>,
    pub wi_state: Option<String>,
    pub created_by: Option<String>,
    pub from_date: Option<String>,
    pub to_date: Option<String>,
}

/// Adds trigram FTS5 tables for fast local substring search across synced PRs
/// and Work Items (including Japanese text). Existing `work_items_fts` is left
/// untouched so older callers keep working unchanged.
pub(super) fn migrate_v42(conn: &Connection) -> Result<()> {
    let tx = conn.unchecked_transaction()?;
    if super::table_exists(&tx, "pull_requests")? {
        tx.execute_batch(
            "DROP TRIGGER IF EXISTS pull_requests_search_fts_au;
             DROP TRIGGER IF EXISTS pull_requests_search_fts_ad;
             DROP TRIGGER IF EXISTS pull_requests_search_fts_ai;
             DROP TABLE IF EXISTS pull_requests_search_fts;

             CREATE VIRTUAL TABLE pull_requests_search_fts USING fts5(
                 org_id UNINDEXED,
                 title,
                 repository_name,
                 project_name,
                 created_by,
                 source_ref_name,
                 target_ref_name,
                 tokenize='trigram'
             );

             CREATE TRIGGER pull_requests_search_fts_ai
                 AFTER INSERT ON pull_requests BEGIN
                     INSERT INTO pull_requests_search_fts(
                         rowid, org_id, title, repository_name, project_name,
                         created_by, source_ref_name, target_ref_name
                     )
                     VALUES (
                         new.rowid, new.org_id, new.title, new.repository_name, new.project_name,
                         coalesce(new.created_by, ''), new.source_ref_name, new.target_ref_name
                     );
                 END;

             CREATE TRIGGER pull_requests_search_fts_ad
                 AFTER DELETE ON pull_requests BEGIN
                     DELETE FROM pull_requests_search_fts WHERE rowid = old.rowid;
                 END;

             CREATE TRIGGER pull_requests_search_fts_au
                 AFTER UPDATE ON pull_requests BEGIN
                     DELETE FROM pull_requests_search_fts WHERE rowid = old.rowid;
                     INSERT INTO pull_requests_search_fts(
                         rowid, org_id, title, repository_name, project_name,
                         created_by, source_ref_name, target_ref_name
                     )
                     VALUES (
                         new.rowid, new.org_id, new.title, new.repository_name, new.project_name,
                         coalesce(new.created_by, ''), new.source_ref_name, new.target_ref_name
                     );
                 END;

             INSERT INTO pull_requests_search_fts(
                 rowid, org_id, title, repository_name, project_name,
                 created_by, source_ref_name, target_ref_name
             )
             SELECT
                 rowid, org_id, title, repository_name, project_name,
                 coalesce(created_by, ''), source_ref_name, target_ref_name
             FROM pull_requests;",
        )?;
    }
    if super::table_exists(&tx, "work_items")? {
        tx.execute_batch(
            "DROP TRIGGER IF EXISTS work_items_search_fts_au;
             DROP TRIGGER IF EXISTS work_items_search_fts_ad;
             DROP TRIGGER IF EXISTS work_items_search_fts_ai;
             DROP TABLE IF EXISTS work_items_search_fts;

             CREATE VIRTUAL TABLE work_items_search_fts USING fts5(
                 org_id UNINDEXED,
                 title,
                 project_name,
                 work_item_type,
                 state,
                 assigned_to,
                 tags,
                 tokenize='trigram'
             );

             CREATE TRIGGER work_items_search_fts_ai
                 AFTER INSERT ON work_items BEGIN
                     INSERT INTO work_items_search_fts(
                         rowid, org_id, title, project_name,
                         work_item_type, state, assigned_to, tags
                     )
                     VALUES (
                         new.rowid, new.org_id, new.title, new.project_name,
                         coalesce(new.work_item_type, ''), coalesce(new.state, ''),
                         coalesce(new.assigned_to, ''), coalesce(new.tags, '')
                     );
                 END;

             CREATE TRIGGER work_items_search_fts_ad
                 AFTER DELETE ON work_items BEGIN
                     DELETE FROM work_items_search_fts WHERE rowid = old.rowid;
                 END;

             CREATE TRIGGER work_items_search_fts_au
                 AFTER UPDATE ON work_items BEGIN
                     DELETE FROM work_items_search_fts WHERE rowid = old.rowid;
                     INSERT INTO work_items_search_fts(
                         rowid, org_id, title, project_name,
                         work_item_type, state, assigned_to, tags
                     )
                     VALUES (
                         new.rowid, new.org_id, new.title, new.project_name,
                         coalesce(new.work_item_type, ''), coalesce(new.state, ''),
                         coalesce(new.assigned_to, ''), coalesce(new.tags, '')
                     );
                 END;

             INSERT INTO work_items_search_fts(
                 rowid, org_id, title, project_name,
                 work_item_type, state, assigned_to, tags
             )
             SELECT
                 rowid, org_id, title, project_name,
                 coalesce(work_item_type, ''), coalesce(state, ''),
                 coalesce(assigned_to, ''), coalesce(tags, '')
             FROM work_items;",
        )?;
    }
    tx.pragma_update(None, "user_version", 42)?;
    tx.commit()?;
    Ok(())
}

impl AppDatabase {
    pub fn search_local_index(
        &self,
        org_id: &str,
        query: &str,
        filters: &LocalSearchFilters,
        limit: usize,
    ) -> Result<(Vec<CachedPr>, Vec<CachedWorkItem>)> {
        let conn = self.open()?;
        let prs = search_local_pull_requests(&conn, org_id, query, filters, limit)?;
        let wis = search_local_work_items(&conn, org_id, query, filters, limit)?;
        Ok((prs, wis))
    }
}

fn fts_trigram_query(raw: &str) -> String {
    format!("\"{}\"", raw.replace('"', "\"\""))
}

fn escape_like(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 2);
    out.push('%');
    for ch in raw.chars() {
        if matches!(ch, '%' | '_' | '\\') {
            out.push('\\');
        }
        out.push(ch);
    }
    out.push('%');
    out
}

fn numeric_id(raw: &str) -> Option<i64> {
    (!raw.is_empty() && raw.bytes().all(|b| b.is_ascii_digit()))
        .then(|| raw.parse::<i64>().ok())
        .flatten()
        .filter(|id| *id > 0)
}

fn search_local_pull_requests(
    conn: &Connection,
    org_id: &str,
    query: &str,
    filters: &LocalSearchFilters,
    limit: usize,
) -> Result<Vec<CachedPr>> {
    let trimmed = query.trim();
    let id = numeric_id(trimmed);
    let use_fts = id.is_none() && trimmed.chars().count() >= 3;

    let mut sql = if use_fts {
        String::from(
            "SELECT p.org_id, p.project_id, p.project_name, p.repository_id, p.repository_name, \
             p.pull_request_id, p.title, p.status, p.created_by, p.created_by_id, \
             p.creation_date, p.source_ref_name, p.target_ref_name, p.web_url, p.is_draft \
             FROM pull_requests_search_fts \
             JOIN pull_requests p ON p.rowid = pull_requests_search_fts.rowid \
             WHERE p.org_id = ? AND pull_requests_search_fts MATCH ?",
        )
    } else {
        String::from(
            "SELECT p.org_id, p.project_id, p.project_name, p.repository_id, p.repository_name, \
             p.pull_request_id, p.title, p.status, p.created_by, p.created_by_id, \
             p.creation_date, p.source_ref_name, p.target_ref_name, p.web_url, p.is_draft \
             FROM pull_requests p WHERE p.org_id = ?",
        )
    };
    let mut values: Vec<Value> = vec![Value::Text(org_id.to_string())];
    if use_fts {
        values.push(Value::Text(fts_trigram_query(trimmed)));
    } else if let Some(id) = id {
        sql.push_str(" AND p.pull_request_id = ?");
        values.push(Value::Integer(id));
    } else if !trimmed.is_empty() {
        sql.push_str(
            " AND (p.title LIKE ? ESCAPE '\\' OR p.repository_name LIKE ? ESCAPE '\\' \
             OR coalesce(p.created_by, '') LIKE ? ESCAPE '\\')",
        );
        let pattern = escape_like(trimmed);
        values.push(Value::Text(pattern.clone()));
        values.push(Value::Text(pattern.clone()));
        values.push(Value::Text(pattern));
    }
    if let Some(project) = filters.project_name.as_deref() {
        sql.push_str(" AND lower(p.project_name) = lower(?)");
        values.push(Value::Text(project.to_string()));
    }
    if !filters.pr_statuses.is_empty() {
        let placeholders = vec!["?"; filters.pr_statuses.len()].join(", ");
        sql.push_str(&format!(" AND lower(p.status) IN ({placeholders})"));
        for status in &filters.pr_statuses {
            values.push(Value::Text(status.to_ascii_lowercase()));
        }
    }
    if let Some(author) = filters.created_by.as_deref() {
        sql.push_str(" AND lower(coalesce(p.created_by, '')) LIKE lower(?) ESCAPE '\\'");
        values.push(Value::Text(escape_like(author)));
    }
    if let Some(from) = filters.from_date.as_deref() {
        sql.push_str(" AND substr(p.creation_date, 1, 10) >= ?");
        values.push(Value::Text(from.to_string()));
    }
    if let Some(to) = filters.to_date.as_deref() {
        sql.push_str(" AND substr(p.creation_date, 1, 10) <= ?");
        values.push(Value::Text(to.to_string()));
    }
    sql.push_str(" ORDER BY p.creation_date DESC LIMIT ?");
    values.push(Value::Integer(limit as i64));

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(values), |row| {
        Ok(CachedPr {
            org_id: row.get(0)?,
            project_id: row.get(1)?,
            project_name: row.get(2)?,
            repository_id: row.get(3)?,
            repository_name: row.get(4)?,
            pull_request_id: row.get(5)?,
            title: row.get(6)?,
            status: row.get(7)?,
            created_by: row.get(8)?,
            created_by_id: row.get(9)?,
            creation_date: row.get(10)?,
            source_ref_name: row.get(11)?,
            target_ref_name: row.get(12)?,
            web_url: row.get(13)?,
            is_draft: row.get::<_, i64>(14)? != 0,
            source_commit_id: None,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

fn search_local_work_items(
    conn: &Connection,
    org_id: &str,
    query: &str,
    filters: &LocalSearchFilters,
    limit: usize,
) -> Result<Vec<CachedWorkItem>> {
    let trimmed = query.trim();
    let id = numeric_id(trimmed);
    let use_fts = id.is_none() && trimmed.chars().count() >= 3;

    let mut sql = if use_fts {
        String::from(
            "SELECT w.org_id, w.project_id, w.project_name, w.id, w.title, w.work_item_type, \
             w.state, w.assigned_to, w.assigned_to_unique_name, w.changed_date, w.web_url, w.tags \
             FROM work_items_search_fts \
             JOIN work_items w ON w.rowid = work_items_search_fts.rowid \
             WHERE w.org_id = ? AND work_items_search_fts MATCH ?",
        )
    } else {
        String::from(
            "SELECT w.org_id, w.project_id, w.project_name, w.id, w.title, w.work_item_type, \
             w.state, w.assigned_to, w.assigned_to_unique_name, w.changed_date, w.web_url, w.tags \
             FROM work_items w WHERE w.org_id = ?",
        )
    };
    let mut values: Vec<Value> = vec![Value::Text(org_id.to_string())];
    if use_fts {
        values.push(Value::Text(fts_trigram_query(trimmed)));
    } else if let Some(id) = id {
        sql.push_str(" AND w.id = ?");
        values.push(Value::Integer(id));
    } else if !trimmed.is_empty() {
        sql.push_str(
            " AND (w.title LIKE ? ESCAPE '\\' OR coalesce(w.tags, '') LIKE ? ESCAPE '\\' \
             OR coalesce(w.assigned_to, '') LIKE ? ESCAPE '\\')",
        );
        let pattern = escape_like(trimmed);
        values.push(Value::Text(pattern.clone()));
        values.push(Value::Text(pattern.clone()));
        values.push(Value::Text(pattern));
    }
    if let Some(project) = filters.project_name.as_deref() {
        sql.push_str(" AND lower(w.project_name) = lower(?)");
        values.push(Value::Text(project.to_string()));
    }
    if let Some(state) = filters.wi_state.as_deref() {
        sql.push_str(" AND lower(coalesce(w.state, '')) = lower(?)");
        values.push(Value::Text(state.to_string()));
    }
    if let Some(from) = filters.from_date.as_deref() {
        sql.push_str(" AND substr(coalesce(w.changed_date, ''), 1, 10) >= ?");
        values.push(Value::Text(from.to_string()));
    }
    if let Some(to) = filters.to_date.as_deref() {
        sql.push_str(" AND substr(coalesce(w.changed_date, ''), 1, 10) <= ?");
        values.push(Value::Text(to.to_string()));
    }
    sql.push_str(" ORDER BY coalesce(w.changed_date, '') DESC, w.id DESC LIMIT ?");
    values.push(Value::Integer(limit as i64));

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(values), |row| {
        Ok(CachedWorkItem {
            org_id: row.get(0)?,
            project_id: row.get(1)?,
            project_name: row.get(2)?,
            id: row.get(3)?,
            title: row.get(4)?,
            work_item_type: row.get(5)?,
            state: row.get(6)?,
            assigned_to: row.get(7)?,
            assigned_to_unique_name: row.get(8)?,
            changed_date: row.get(9)?,
            web_url: row.get(10)?,
            tags: row.get(11)?,
        })
    })?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::OrganizationDraft;

    fn setup() -> (tempfile::NamedTempFile, AppDatabase) {
        let file = tempfile::NamedTempFile::new().unwrap();
        let db = AppDatabase::new(file.path().into());
        db.initialize().unwrap();
        db.upsert_organization(OrganizationDraft {
            id: "contoso".into(),
            name: "contoso".into(),
            display_name: None,
            base_url: "https://dev.azure.com/contoso".into(),
            auth_provider: "pat".into(),
            credential_key: "test-placeholder".into(),
            authenticated_user_id: None,
            authenticated_user_display_name: None,
            authenticated_user_unique_name: None,
            provider_kind: "azdo".into(),
        })
        .unwrap();
        (file, db)
    }

    #[test]
    fn trigram_fts_finds_japanese_substrings_and_short_queries() {
        let (_file, db) = setup();
        db.replace_pull_requests_for_projects(
            "contoso",
            &["p1"],
            &[CachedPr {
                org_id: "contoso".into(),
                project_id: "p1".into(),
                project_name: "Platform".into(),
                repository_id: "r1".into(),
                repository_name: "api".into(),
                pull_request_id: 101,
                title: "ログイン認証のタイムアウトを修正".into(),
                status: "active".into(),
                created_by: Some("Alice".into()),
                created_by_id: None,
                creation_date: "2026-05-01T00:00:00Z".into(),
                source_ref_name: "fix/auth".into(),
                target_ref_name: "main".into(),
                web_url: None,
                is_draft: false,
                source_commit_id: None,
            }],
        )
        .unwrap();
        db.upsert_work_items(&[CachedWorkItem {
            org_id: "contoso".into(),
            project_id: "p1".into(),
            project_name: "Platform".into(),
            id: 502,
            title: "認証エラーの調査".into(),
            work_item_type: Some("Bug".into()),
            state: Some("Active".into()),
            assigned_to: Some("Bob".into()),
            assigned_to_unique_name: None,
            changed_date: Some("2026-05-02T00:00:00Z".into()),
            web_url: None,
            tags: Some("auth; 緊急".into()),
        }])
        .unwrap();

        let (prs, wis) = db
            .search_local_index("contoso", "タイムア", &LocalSearchFilters::default(), 20)
            .unwrap();
        assert_eq!(prs.len(), 1);
        assert_eq!(prs[0].pull_request_id, 101);
        assert!(wis.is_empty());

        let (prs_short, wis_short) = db
            .search_local_index("contoso", "認証", &LocalSearchFilters::default(), 20)
            .unwrap();
        assert_eq!(prs_short.len(), 1);
        assert_eq!(wis_short.len(), 1);

        let (prs_id, _) = db
            .search_local_index("contoso", "101", &LocalSearchFilters::default(), 20)
            .unwrap();
        assert_eq!(prs_id.len(), 1);

        let (_, wis_quote) = db
            .search_local_index(
                "contoso",
                "認証\"エラー",
                &LocalSearchFilters::default(),
                20,
            )
            .unwrap();
        assert!(wis_quote.is_empty());

        // Re-running initialize stays idempotent.
        db.initialize().unwrap();
    }
}
