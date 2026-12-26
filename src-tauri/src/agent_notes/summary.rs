//! Per-item note counts across one target's notes, for grid badges, change
//! detection and desktop notifications.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};

use super::{list_notes, ops, AgentNote, NoteTarget, DONE_DIR, DRAFT_DIR, TRASH_DIR};
use crate::error::Result;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SummarizeAgentNotesInput {
    pub target: NoteTarget,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentNoteSummary {
    pub item_id: i64,
    /// All open notes, including the ones below.
    pub open: usize,
    /// Open notes whose last reply is from the agent: it asked something or
    /// reported it could not finish, and waits for the user.
    pub needs_you: usize,
    pub drafts: usize,
    pub done: usize,
    /// Done notes the agent finished (not the ones the user resolved).
    pub done_by_agent: usize,
    /// Latest agent reply across the item's notes.
    pub last_agent_reply_at: Option<String>,
    /// Changes whenever any note file of the item changes.
    pub last_modified_at: Option<String>,
}

/// Name, size and time of every file in an item's note folders, taken from the
/// folder listing so that no file is opened.
type Fingerprint = Vec<(PathBuf, u64, Option<SystemTime>)>;

/// The last summary of each item folder (`None`: it had no notes), kept because
/// DevDeck asks every few seconds and handled notes are never removed.
type Summaries = HashMap<PathBuf, (Fingerprint, Option<AgentNoteSummary>)>;

fn cached_summaries() -> &'static Mutex<Summaries> {
    static SUMMARIES: OnceLock<Mutex<Summaries>> = OnceLock::new();
    SUMMARIES.get_or_init(Default::default)
}

fn fingerprint(dir: &Path) -> Option<Fingerprint> {
    let mut files = Vec::new();
    for dir in [dir.to_path_buf(), dir.join(DONE_DIR), dir.join(DRAFT_DIR)] {
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return None,
        };
        for entry in entries {
            let entry = entry.ok()?;
            let metadata = entry.metadata().ok()?;
            // The listing knows nothing about the file behind a link.
            if metadata.is_symlink() {
                return None;
            }
            if !metadata.is_dir() {
                files.push((entry.path(), metadata.len(), metadata.modified().ok()));
            }
        }
    }
    files.sort();
    Some(files)
}

/// The item's summary, reading its notes only when one of them changed.
fn summarize_folder(
    root: &Path,
    target: NoteTarget,
    item_id: i64,
    dir: PathBuf,
) -> Result<Option<AgentNoteSummary>> {
    // Taken before the notes are read, so a change made meanwhile shows up as a
    // difference the next time.
    let current = fingerprint(&dir);
    if let Some(current) = &current {
        let cached = cached_summaries()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some((_, summary)) = cached.get(&dir).filter(|(seen, _)| seen == current) {
            let summary = summary.clone();
            drop(cached);
            // Reading the notes would have done this.
            ops::purge_old_trash(&dir.join(TRASH_DIR));
            return Ok(summary);
        }
    }
    let notes = list_notes(root, target, item_id)?;
    let summary = (!notes.is_empty()).then(|| summarize_item(item_id, &notes));
    if let Some(current) = current {
        cached_summaries()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .insert(dir, (current, summary.clone()));
    }
    Ok(summary)
}

/// Whether the note is waiting for the user.
pub(crate) fn needs_you(note: &AgentNote) -> bool {
    note.status == "open"
        && note
            .replies
            .last()
            .is_some_and(|reply| reply.author != "user")
}

pub(crate) fn summarize(root: &Path, target: NoteTarget) -> Result<Vec<AgentNoteSummary>> {
    let Ok(entries) = fs::read_dir(root) else {
        return Ok(Vec::new());
    };
    let prefix = format!("{}-", target.dir_prefix());
    let mut summaries = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(item_id) = name
            .to_str()
            .and_then(|name| name.strip_prefix(&prefix))
            .and_then(|id| id.parse::<i64>().ok())
            .filter(|id| *id > 0)
        else {
            continue;
        };
        summaries.extend(summarize_folder(root, target, item_id, entry.path())?);
    }
    summaries.sort_by_key(|summary| summary.item_id);
    Ok(summaries)
}

fn summarize_item(item_id: i64, notes: &[AgentNote]) -> AgentNoteSummary {
    let count = |pred: &dyn Fn(&AgentNote) -> bool| notes.iter().filter(|n| pred(n)).count();
    AgentNoteSummary {
        item_id,
        open: count(&|n| n.status == "open"),
        needs_you: count(&|n| needs_you(n)),
        drafts: count(&|n| n.status == "draft"),
        done: count(&|n| n.status == "done"),
        done_by_agent: count(&|n| {
            n.status == "done" && n.resolved.as_deref() != Some(super::ops::RESOLVED_BY_USER)
        }),
        last_agent_reply_at: notes
            .iter()
            .flat_map(|n| n.replies.iter())
            .filter(|reply| reply.author != "user")
            .map(|reply| reply.created_at.clone())
            .max(),
        last_modified_at: notes.iter().filter_map(|n| n.modified_at.clone()).max(),
    }
}
