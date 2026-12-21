//! The files automatic runs keep per item under `auto-agent/`: finding the
//! histories, and the items the user excluded from automatic runs.

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use crate::agent_notes::NoteTarget;
use crate::db::AppDatabase;

type Key = (String, &'static str, i64);

fn target_str(target: NoteTarget) -> &'static str {
    match target {
        NoteTarget::PullRequest => "pull-request",
        NoteTarget::WorkItem => "work-item",
        NoteTarget::Ask => "pipeline",
    }
}

pub(super) fn key(org_id: &str, target: NoteTarget, id: i64) -> Key {
    (org_id.to_string(), target_str(target), id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExcludedItem {
    organization_id: String,
    target: NoteTarget,
    id: i64,
}

/// Items automatic runs leave alone. Nothing writes `auto-agent/excluded.json`
/// any more; exclusions made while Agent Work existed stay in force.
pub(super) fn excluded_keys(db: &AppDatabase) -> HashSet<Key> {
    let path = db.data_dir().join("auto-agent").join("excluded.json");
    let items: Vec<ExcludedItem> = fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    items
        .into_iter()
        .map(|e| key(&e.organization_id, e.target, e.id))
        .collect()
}

/// `pr-12.json` / `wi-34.json`; the label, temp and log files are skipped.
fn parse_history_name(name: &str) -> Option<(NoteTarget, i64)> {
    let stem = name.strip_suffix(".json")?;
    let (target, id) = if let Some(id) = stem.strip_prefix("pr-") {
        (NoteTarget::PullRequest, id)
    } else if let Some(id) = stem.strip_prefix("pipeline-") {
        (NoteTarget::Ask, id)
    } else {
        (NoteTarget::WorkItem, stem.strip_prefix("wi-")?)
    };
    Some((target, id.parse().ok()?))
}

/// The history file of every pipeline investigation.
pub(super) fn pipeline_histories(db: &AppDatabase) -> Vec<PathBuf> {
    let children = |path: &Path| -> Vec<PathBuf> {
        fs::read_dir(path)
            .map(|entries| entries.flatten().map(|e| e.path()).collect())
            .unwrap_or_default()
    };
    children(&db.data_dir().join("auto-agent"))
        .iter()
        .flat_map(|org| children(org))
        .flat_map(|scope| children(&scope))
        .filter(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .and_then(parse_history_name)
                .is_some_and(|(target, _)| target == NoteTarget::Ask)
        })
        .collect()
}

#[cfg(test)]
mod tests;
