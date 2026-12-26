//! Inbox rows for failed runs of the pipelines the user watches: one row per
//! pipeline, about its newest failed run.
//!
//! The watch list lives in the frontend, which polls it, so the frontend
//! reports what it saw and the rows are brought in line with that here.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;

use crate::error::Result;

use super::action_inbox::{format_time, insert_inbox_items};
use super::inbox_threads::insert_row;
use super::{AppDatabase, NewInboxItem};

pub(super) const PIPELINE_FAILED_KIND: &str = "pipeline_failed";

/// A watched pipeline and how its newest finished run ended.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchedPipeline {
    pub organization_id: String,
    pub project_id: String,
    pub project_name: String,
    pub definition_id: i64,
    pub definition_name: String,
    /// The newest finished run did not fail.
    pub passed: bool,
    /// The newest finished run, when it failed. Unset together with `passed`
    /// when nothing is known (runs not loaded yet), which changes nothing.
    pub failed_run: Option<FailedPipelineRun>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FailedPipelineRun {
    pub build_id: i64,
    /// `main · #20261226.3`: what the list shows after the pipeline's name.
    pub summary: String,
    pub requested_for: Option<String>,
    pub web_url: Option<String>,
}

impl AppDatabase {
    /// `watched` is the whole watch list: rows of a pipeline that is not in it
    /// are finished, like those of one that passed. Returns the changed rows.
    pub fn report_watched_pipelines(&self, watched: &[WatchedPipeline]) -> Result<usize> {
        let mut conn = self.open()?;
        let now = Utc::now();
        let mut changed = finish_settled(&mut conn, watched, now)?;
        let organizations: HashSet<String> = {
            let mut stmt = conn.prepare("SELECT id FROM organizations")?;
            let ids = stmt.query_map([], |row| row.get(0))?;
            ids.collect::<rusqlite::Result<_>>()?
        };
        let failures: Vec<NewInboxItem> = watched
            .iter()
            // The watch list can outlive the connection it was made with.
            .filter(|pipeline| organizations.contains(&pipeline.organization_id))
            .filter_map(|pipeline| {
                let run = pipeline.failed_run.as_ref()?;
                Some(NewInboxItem {
                    organization_id: pipeline.organization_id.clone(),
                    kind: PIPELINE_FAILED_KIND.into(),
                    subject_id: pipeline.definition_id,
                    project_id: pipeline.project_id.clone(),
                    project_name: pipeline.project_name.clone(),
                    repository_id: String::new(),
                    repository_name: String::new(),
                    thread_id: 0,
                    comment_id: run.build_id,
                    title: pipeline.definition_name.clone(),
                    author: run.requested_for.clone(),
                    snippet: Some(run.summary.clone()),
                    web_url: run.web_url.clone(),
                    file_path: None,
                    line: None,
                })
            })
            .collect();
        if !failures.is_empty() {
            changed += insert_inbox_items(&conn, &failures, now)?;
        }
        Ok(changed)
    }
}

fn finish_settled(
    conn: &mut Connection,
    watched: &[WatchedPipeline],
    now: DateTime<Utc>,
) -> Result<usize> {
    let passed: HashMap<(&str, i64), bool> = watched
        .iter()
        .map(|p| ((p.organization_id.as_str(), p.definition_id), p.passed))
        .collect();
    let tx = conn.transaction()?;
    let open: Vec<(i64, String, i64)> = {
        let mut stmt = tx.prepare(
            "SELECT id, org_id, subject_id FROM action_inbox_items \
             WHERE kind = ?1 AND state != 'done'",
        )?;
        let rows = stmt.query_map([PIPELINE_FAILED_KIND], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    let mut finished = 0;
    for (id, org_id, definition_id) in open {
        if *passed
            .get(&(org_id.as_str(), definition_id))
            .unwrap_or(&true)
        {
            finished += tx.execute(
                "UPDATE action_inbox_items SET state = 'done', snoozed_until = NULL, done_at = ?2 \
                 WHERE id = ?1",
                params![id, format_time(now)],
            )?;
        }
    }
    tx.commit()?;
    Ok(finished)
}

/// A newer failed run updates the pipeline's row and brings it back; the run
/// already listed changes nothing, so Done stays done.
pub(super) fn upsert_pipeline_failure(
    conn: &Connection,
    item: &NewInboxItem,
    detected_at: &str,
) -> Result<usize> {
    let existing: Option<(i64, i64)> = conn
        .query_row(
            "SELECT id, comment_id FROM action_inbox_items \
             WHERE org_id = ?1 AND kind = ?2 AND subject_id = ?3 \
             ORDER BY comment_id DESC LIMIT 1",
            params![item.organization_id, item.kind, item.subject_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((id, build_id)) = existing else {
        return insert_row(conn, item, detected_at);
    };
    if item.comment_id <= build_id {
        return Ok(0);
    }
    Ok(conn.execute(
        "UPDATE action_inbox_items SET comment_id = ?2, title = ?3, author = ?4, snippet = ?5, \
             web_url = ?6, detected_at = ?7, \
             hit_count = CASE WHEN state = 'done' THEN 1 ELSE hit_count + 1 END, \
             state = 'open', snoozed_until = NULL, done_at = NULL \
         WHERE id = ?1",
        params![
            id,
            item.comment_id,
            item.title,
            item.author,
            item.snippet,
            item.web_url,
            detected_at,
        ],
    )?)
}
