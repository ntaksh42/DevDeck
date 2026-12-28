//! Disposable, account-scoped PR file pairs. Store only immutable, complete
//! responses. The frontend's edit plan is optional and can be rebuilt independently.
mod protect;
#[cfg(all(test, windows))]
mod tests;

use std::io::{Read, Write};
use std::time::Duration;

use super::{AppDatabase, Organization};
use crate::pr_review::{GetPullRequestFileDiffInput, PrFileDiff};
use flate2::{read::ZlibDecoder, write::ZlibEncoder, Compression};
use rusqlite::{params, Connection, TransactionBehavior};
use serde::Serialize;
use sha2::{Digest, Sha256};

const LIMIT: i64 = 1_000_000_000;
const MAX_SOURCE: usize = 16 * 1024 * 1024;
const MAX_PLAN: usize = 1024 * 1024;
const AGE: i64 = 7 * 86400;
/// Give up on caching rather than keep the reader waiting behind a sync write.
const WRITE_WAIT: Duration = Duration::from_millis(500);

pub(super) fn migrate_v43(conn: &Connection) -> rusqlite::Result<()> {
    let tx = conn.unchecked_transaction()?;
    tx.execute_batch("
        CREATE TABLE IF NOT EXISTS pr_diff_cache(
            id TEXT NOT NULL PRIMARY KEY,
            org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
            repository_id TEXT NOT NULL,
            pull_request_id INTEGER NOT NULL,
            created INTEGER NOT NULL,
            accessed INTEGER NOT NULL,
            source BLOB NOT NULL,
            plan BLOB,
            bytes INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS pr_diff_by_pr ON pr_diff_cache(org_id, repository_id, pull_request_id);
        CREATE INDEX IF NOT EXISTS pr_diff_expiry ON pr_diff_cache(created);
        CREATE INDEX IF NOT EXISTS pr_diff_lru ON pr_diff_cache(accessed);
        CREATE TABLE IF NOT EXISTS pr_diff_budget(total INTEGER NOT NULL);
        INSERT INTO pr_diff_budget SELECT 0 WHERE NOT EXISTS(SELECT 1 FROM pr_diff_budget);
        CREATE TRIGGER IF NOT EXISTS pr_diff_add AFTER INSERT ON pr_diff_cache
        BEGIN UPDATE pr_diff_budget SET total = total + NEW.bytes; END;
        CREATE TRIGGER IF NOT EXISTS pr_diff_resize AFTER UPDATE OF bytes ON pr_diff_cache
        BEGIN UPDATE pr_diff_budget SET total = total + NEW.bytes - OLD.bytes; END;
        CREATE TRIGGER IF NOT EXISTS pr_diff_remove AFTER DELETE ON pr_diff_cache
        BEGIN UPDATE pr_diff_budget SET total = total - OLD.bytes; END;
        PRAGMA user_version = 43;",
    )?;
    if super::table_exists(&tx, "organizations").unwrap_or(false) {
        tx.execute_batch(
            "CREATE TRIGGER IF NOT EXISTS clear_pr_diff_on_reconnect
             AFTER UPDATE OF authenticated_user_id, base_url, auth_provider ON organizations
             BEGIN DELETE FROM pr_diff_cache WHERE org_id = OLD.id; END;",
        )?;
    }
    tx.commit()
}

pub(super) fn expire(conn: &Connection) -> rusqlite::Result<usize> {
    conn.execute(
        "DELETE FROM pr_diff_cache WHERE created <= unixepoch() - ?1",
        [AGE],
    )
}

// Snapshots replace whole projects. Check both lists only AFTER reinserting active rows.
pub(super) fn prune_closed(tx: &Connection, org: &str) -> rusqlite::Result<usize> {
    tx.execute("DELETE FROM pr_diff_cache WHERE org_id=?1 AND (repository_id,pull_request_id) IN (
        SELECT repository_id,pull_request_id FROM pr_diff_cache WHERE org_id=?1
        EXCEPT SELECT repository_id,pull_request_id FROM pull_requests WHERE org_id=?1 AND status='active'
        EXCEPT SELECT repository_id,pull_request_id FROM review_pull_requests WHERE org_id=?1
    )", [org])
}

fn pack(bytes: &[u8], binding: &str) -> Option<Vec<u8>> {
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
    encoder.write_all(bytes).ok()?;
    protect::transform(&encoder.finish().ok()?, binding, true)
}

fn unpack(bytes: &[u8], binding: &str, limit: usize) -> Option<Vec<u8>> {
    let compressed = protect::transform(bytes, binding, false)?;
    let mut buffer = Vec::new();
    ZlibDecoder::new(&compressed[..])
        .take(limit as u64 + 1)
        .read_to_end(&mut buffer)
        .ok()?;
    (buffer.len() <= limit).then_some(buffer)
}

fn trim(tx: &Connection, limit: i64) -> rusqlite::Result<()> {
    expire(tx)?;
    let bytes: i64 = tx.query_row("SELECT total FROM pr_diff_budget", [], |r| r.get(0))?;
    if bytes > limit {
        // Evict a small batch to avoid hitting the cap on every subsequent insert.
        let mut remaining = bytes;
        while remaining > limit - limit / 20 {
            let removed = tx.execute(
                "DELETE FROM pr_diff_cache WHERE rowid IN (
                SELECT rowid FROM pr_diff_cache ORDER BY accessed, rowid LIMIT 32)",
                [],
            )?;
            if removed == 0 {
                break;
            }
            remaining = tx.query_row("SELECT total FROM pr_diff_budget", [], |r| r.get(0))?;
        }
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Response {
    #[serde(flatten)]
    pub file: PrFileDiff,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cached_plan: Option<String>,
}

pub(crate) struct Entry {
    id: String,
    org: String,
    revision: String,
    repo: String,
    pr: i64,
}

impl Entry {
    pub fn new(org: &Organization, input: &GetPullRequestFileDiffInput) -> Option<Self> {
        if !cfg!(windows) || org.authenticated_user_id.as_deref()?.is_empty() {
            return None;
        }
        let immutable = |id: &Option<String>| {
            id.as_ref().is_some_and(|s| {
                matches!(s.len(), 40 | 64) && s.bytes().all(|c| c.is_ascii_hexdigit())
            })
        };
        if !(input.change_type == "add" || immutable(&input.base_commit_id))
            || !(input.change_type == "delete" || immutable(&input.target_commit_id))
        {
            return None;
        }
        let bytes = serde_json::to_vec(&(
            "file-pair-v1",
            &org.provider_kind,
            &org.base_url,
            &org.id,
            &org.authenticated_user_id,
            &org.updated_at,
            input.pr.pull_request_id,
            &input.pr.project_id,
            &input.pr.repository_id,
            &input.file_path,
            &input.original_path,
            &input.change_type,
            &input.base_commit_id,
            &input.target_commit_id,
        ))
        .ok()?;
        Some(Self {
            id: format!("{:x}", Sha256::digest(bytes)),
            org: org.id.clone(),
            revision: org.updated_at.clone(),
            repo: input.pr.repository_id.clone(),
            pr: input.pr.pull_request_id,
        })
    }

    pub fn read(&self, db: &AppDatabase) -> Option<Response> {
        let conn = db.open().ok()?;
        let (encrypted, plan): (Vec<u8>, Option<Vec<u8>>) = conn.query_row(
            "SELECT source, plan FROM pr_diff_cache WHERE id = ?1 AND created > unixepoch() - ?2",
            params![self.id, AGE], |row| Ok((row.get(0)?, row.get(1)?))
        ).ok()?;
        let bytes = unpack(&encrypted, &self.id, MAX_SOURCE)?;
        // Not worth waiting for: a sync write may hold the lock for seconds.
        conn.busy_timeout(Duration::ZERO).ok()?;
        let _ = conn.execute("UPDATE pr_diff_cache SET accessed=unixepoch() WHERE id=?1 AND accessed < unixepoch() - 60", [&self.id]);
        let file = serde_json::from_slice(&bytes).ok()?;
        let cached_plan = plan.and_then(|data| {
            String::from_utf8(unpack(&data, &format!("plan:{}", self.id), MAX_PLAN)?).ok()
        });
        Some(Response {
            file,
            cache_id: Some(self.id.clone()),
            cached_plan,
        })
    }

    pub fn store(&self, db: &AppDatabase, file: &PrFileDiff) -> Option<String> {
        if file.base_unavailable_reason.is_some()
            || file.target_unavailable_reason.is_some()
            || (file.base_content.is_none() && file.target_content.is_none())
        {
            return None;
        }
        let bytes = serde_json::to_vec(file).ok()?;
        if bytes.len() > MAX_SOURCE {
            return None;
        }
        let source = pack(&bytes, &self.id)?;
        let mut conn = db.open().ok()?;
        conn.busy_timeout(WRITE_WAIT).ok()?;
        let tx = conn
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .ok()?;
        // A fetch can finish after the user removed or replaced the connection.
        let inserted = tx.execute(
            "INSERT OR REPLACE INTO pr_diff_cache(id,org_id,repository_id,pull_request_id,created,accessed,source,bytes)
             SELECT ?1,id,?5,?6,unixepoch(),unixepoch(),?2,length(?2) FROM organizations WHERE id=?3 AND updated_at=?4
             AND (EXISTS(SELECT 1 FROM pull_requests WHERE org_id=?3 AND repository_id=?5 AND pull_request_id=?6 AND status='active')
             OR EXISTS(SELECT 1 FROM review_pull_requests WHERE org_id=?3 AND repository_id=?5 AND pull_request_id=?6))",
            params![self.id, source, self.org, self.revision, self.repo, self.pr],
        ).ok()?;
        trim(&tx, LIMIT).ok()?;
        tx.commit().ok()?;
        (inserted == 1).then(|| self.id.clone())
    }
}

pub(crate) fn save_plan(db: &AppDatabase, id: &str, plan: &str) -> Option<()> {
    if id.len() != 64 || plan.is_empty() || plan.len() > MAX_PLAN {
        return None;
    }
    let data = pack(plan.as_bytes(), &format!("plan:{id}"))?;
    let mut conn = db.open().ok()?;
    conn.busy_timeout(WRITE_WAIT).ok()?;
    let tx = conn
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .ok()?;
    let updated = tx
        .execute(
            "UPDATE pr_diff_cache SET plan=?1, bytes=length(source)+length(?1) WHERE id=?2",
            params![data, id],
        )
        .ok()?;
    trim(&tx, LIMIT).ok()?;
    tx.commit().ok()?;
    (updated == 1).then_some(())
}
