use rusqlite::Connection;

use crate::error::{AppError, Result};

use super::{table_column_exists, table_exists, SCHEMA_VERSION};

pub fn migrate(conn: &Connection) -> Result<()> {
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.pragma_update(None, "recursive_triggers", "ON")?;
    let current: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if current > SCHEMA_VERSION {
        return Err(AppError::Database(format!(
            "database schema version {current} is newer than supported version {SCHEMA_VERSION}"
        )));
    }
    super::migrate_early::migrate_v1_to_v9(conn, current)?;
    if current < 10 {
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS assignee_history(
                org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
                unique_name TEXT NOT NULL,
                display_name TEXT NOT NULL,
                user_id TEXT,
                interaction_count INTEGER NOT NULL DEFAULT 1,
                last_used_at TEXT NOT NULL,
                PRIMARY KEY (org_id, unique_name)
            );
            CREATE INDEX IF NOT EXISTS idx_assignee_history_rank
                ON assignee_history(org_id, interaction_count DESC, last_used_at DESC);

            PRAGMA user_version = 10;
            "#,
        )?;
    }
    if current < 11 {
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS pr_comment_seen(
                organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
                repository_id TEXT NOT NULL,
                pull_request_id INTEGER NOT NULL,
                last_seen_comment_id INTEGER NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (organization_id, repository_id, pull_request_id)
            );

            PRAGMA user_version = 11;
            "#,
        )?;
    }
    if current < 12 {
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS snoozed_items(
                organization_id   TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
                item_type         TEXT NOT NULL,
                item_key          TEXT NOT NULL,
                snooze_until      TEXT NOT NULL,
                baseline_activity TEXT,
                created_at        TEXT NOT NULL,
                PRIMARY KEY (organization_id, item_type, item_key)
            );

            PRAGMA user_version = 12;
            "#,
        )?;
    }
    if current < 13 {
        let tx = conn.unchecked_transaction()?;
        if table_exists(&tx, "review_pull_requests")? {
            if !table_column_exists(&tx, "review_pull_requests", "ci_status")? {
                tx.execute_batch("ALTER TABLE review_pull_requests ADD COLUMN ci_status TEXT;")?;
            }
            if !table_column_exists(&tx, "review_pull_requests", "ci_context")? {
                tx.execute_batch("ALTER TABLE review_pull_requests ADD COLUMN ci_context TEXT;")?;
            }
            if !table_column_exists(&tx, "review_pull_requests", "ci_check_count")? {
                tx.execute_batch(
                    "ALTER TABLE review_pull_requests ADD COLUMN ci_check_count INTEGER NOT NULL DEFAULT 0;",
                )?;
            }
            if !table_column_exists(&tx, "review_pull_requests", "ci_status_updated_at")? {
                tx.execute_batch(
                    "ALTER TABLE review_pull_requests ADD COLUMN ci_status_updated_at TEXT;",
                )?;
            }
        }
        tx.execute_batch("PRAGMA user_version = 13;")?;
        tx.commit()?;
    }
    if current < 14 {
        // On-demand cache of the pull requests that contain a given commit.
        // `fetched_at` records when the lookup ran so it can be refreshed after
        // a TTL; a commit with zero related PRs still records a marker row with
        // pull_request_id = NULL so "no PRs" is cached without re-querying.
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS commit_prs(
                org_id            TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
                repository_id     TEXT NOT NULL,
                commit_id         TEXT NOT NULL,
                pull_request_id   INTEGER,
                pr_repository_id  TEXT,
                title             TEXT,
                status            TEXT,
                my_vote           INTEGER NOT NULL DEFAULT 0,
                my_vote_label     TEXT NOT NULL DEFAULT '',
                web_url           TEXT,
                fetched_at        TEXT NOT NULL,
                PRIMARY KEY (org_id, repository_id, commit_id, pull_request_id)
            );

            PRAGMA user_version = 14;
            "#,
        )?;
    }
    if current < 15 {
        // Rebuild the work item FTS index so unique names (e.g. email
        // addresses) are full-text searchable, not just display names.
        let tx = conn.unchecked_transaction()?;
        if table_exists(&tx, "work_items")? {
            tx.execute_batch(
                r#"
                DROP TRIGGER IF EXISTS work_items_fts_au;
                DROP TRIGGER IF EXISTS work_items_fts_ad;
                DROP TRIGGER IF EXISTS work_items_fts_ai;
                DROP TABLE IF EXISTS work_items_fts;

                CREATE VIRTUAL TABLE work_items_fts USING fts5(
                    org_id UNINDEXED,
                    item_id UNINDEXED,
                    title,
                    work_item_type,
                    assigned_to,
                    assigned_to_unique_name
                );

                CREATE TRIGGER work_items_fts_ai
                    AFTER INSERT ON work_items BEGIN
                        INSERT INTO work_items_fts(rowid, org_id, item_id, title, work_item_type, assigned_to, assigned_to_unique_name)
                        VALUES (new.rowid, new.org_id, new.id, new.title, new.work_item_type, new.assigned_to, new.assigned_to_unique_name);
                    END;

                CREATE TRIGGER work_items_fts_ad
                    AFTER DELETE ON work_items BEGIN
                        DELETE FROM work_items_fts WHERE rowid = old.rowid;
                    END;

                CREATE TRIGGER work_items_fts_au
                    AFTER UPDATE ON work_items BEGIN
                        DELETE FROM work_items_fts WHERE rowid = old.rowid;
                        INSERT INTO work_items_fts(rowid, org_id, item_id, title, work_item_type, assigned_to, assigned_to_unique_name)
                        VALUES (new.rowid, new.org_id, new.id, new.title, new.work_item_type, new.assigned_to, new.assigned_to_unique_name);
                    END;

                INSERT INTO work_items_fts(rowid, org_id, item_id, title, work_item_type, assigned_to, assigned_to_unique_name)
                    SELECT rowid, org_id, id, title, work_item_type, assigned_to, assigned_to_unique_name FROM work_items;
                "#,
            )?;
        }
        tx.execute_batch("PRAGMA user_version = 15;")?;
        tx.commit()?;
    }
    if current < 16 {
        // PR search can now exclude draft PRs, so the active-PR cache needs to
        // remember which rows are drafts. Existing rows default to non-draft and
        // are corrected on the next sync. The table-exists guard keeps partial
        // historical databases (e.g. migration tests that start past step 2)
        // from tripping over a not-yet-created pull_requests table.
        if table_exists(conn, "pull_requests")?
            && !table_column_exists(conn, "pull_requests", "is_draft")?
        {
            conn.execute_batch(
                "ALTER TABLE pull_requests ADD COLUMN is_draft INTEGER NOT NULL DEFAULT 0;",
            )?;
        }
        conn.execute_batch("PRAGMA user_version = 16;")?;
    }
    if current < 17 {
        // Connections can now point at different platforms. `provider_kind`
        // distinguishes Azure DevOps from GitHub; existing rows default to
        // `azdo` so prior connections keep working unchanged. The table-exists
        // guard keeps partial historical databases from tripping over a
        // not-yet-created organizations table.
        if table_exists(conn, "organizations")?
            && !table_column_exists(conn, "organizations", "provider_kind")?
        {
            conn.execute_batch(
                "ALTER TABLE organizations ADD COLUMN provider_kind TEXT NOT NULL DEFAULT 'azdo';",
            )?;
        }
        conn.execute_batch("PRAGMA user_version = 17;")?;
    }
    if current < 18 {
        // The work item grid now shows a Tags column, so the cache needs to
        // remember each item's `System.Tags` value. Existing rows default to
        // NULL (no tags) and are populated on the next sync. The table-exists
        // guards keep partial historical databases from tripping over tables
        // that a truncated migration path has not created yet.
        if table_exists(conn, "work_items")? && !table_column_exists(conn, "work_items", "tags")? {
            conn.execute_batch("ALTER TABLE work_items ADD COLUMN tags TEXT;")?;
        }
        if table_exists(conn, "my_work_items")?
            && !table_column_exists(conn, "my_work_items", "tags")?
        {
            conn.execute_batch("ALTER TABLE my_work_items ADD COLUMN tags TEXT;")?;
        }
        conn.execute_batch("PRAGMA user_version = 18;")?;
    }
    if current < 19 {
        // Notification history: sync now persists desktop-notification-worthy
        // events so the frontend can show a durable inbox, not just a
        // fire-and-forget toast.
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS notifications(
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT NOT NULL,
                organization_id TEXT,
                kind TEXT NOT NULL,
                title TEXT NOT NULL,
                body TEXT,
                payload TEXT NOT NULL,
                is_read INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_notifications_unread
                ON notifications(is_read, id DESC);

            PRAGMA user_version = 19;
            "#,
        )?;
    }
    if current < 20 {
        // waypoint (a separate app) reads this table's active PRs directly out
        // of this SQLite file to avoid polling Azure DevOps a second time; it
        // needs the author's identity GUID (not just the display name already
        // stored in `created_by`) to compute "authored by me" without another
        // API call. The table-exists guard keeps partial historical databases
        // from tripping over a not-yet-created pull_requests table.
        if table_exists(conn, "pull_requests")?
            && !table_column_exists(conn, "pull_requests", "created_by_id")?
        {
            conn.execute_batch("ALTER TABLE pull_requests ADD COLUMN created_by_id TEXT;")?;
        }
        conn.execute_batch("PRAGMA user_version = 20;")?;
    }
    if current < 21 {
        // Local "follow" watchlist for work items. Azure DevOps exposes no public
        // REST API for the server-side follow/subscription, so this stores a
        // denormalized snapshot of the item captured at follow time (title,
        // state, etc.) rather than joining against the work item cache, which
        // may not contain items the user has never searched/synced.
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS followed_work_items(
                organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
                work_item_id    INTEGER NOT NULL,
                project_id      TEXT NOT NULL,
                project_name    TEXT NOT NULL,
                title           TEXT NOT NULL,
                work_item_type  TEXT,
                state           TEXT,
                assigned_to     TEXT,
                web_url         TEXT,
                followed_at     TEXT NOT NULL,
                PRIMARY KEY (organization_id, work_item_id)
            );
            CREATE INDEX IF NOT EXISTS idx_followed_wi_followed_at
                ON followed_work_items(organization_id, followed_at DESC);

            PRAGMA user_version = 21;
            "#,
        )?;
    }
    if current < 22 {
        // The commit's committer (who applied it), distinct from its author, and
        // when. Existing rows stay NULL until the next sync re-reads them.
        if table_exists(conn, "commits")? {
            for column in ["committer_name", "committer_email", "committer_date"] {
                if !table_column_exists(conn, "commits", column)? {
                    conn.execute_batch(&format!("ALTER TABLE commits ADD COLUMN {column} TEXT;"))?;
                }
            }
        }
        conn.execute_batch("PRAGMA user_version = 22;")?;
    }
    if current < 23 {
        // The Commits view and its background sync were removed: drop the
        // commit cache, the commit -> PR lookup cache, and their sync rows.
        conn.execute_batch(
            r#"
            DROP TRIGGER IF EXISTS commits_fts_au;
            DROP TRIGGER IF EXISTS commits_fts_ad;
            DROP TRIGGER IF EXISTS commits_fts_ai;
            DROP TABLE IF EXISTS commits_fts;
            DROP TABLE IF EXISTS commits;
            DROP TABLE IF EXISTS commit_prs;
            "#,
        )?;
        if table_exists(conn, "sync_state")? {
            conn.execute_batch(
                "DELETE FROM sync_state \
                 WHERE scope LIKE 'commits:%' OR scope LIKE 'internal:commit_full_sync:%';",
            )?;
        }
        conn.execute_batch("PRAGMA user_version = 23;")?;
    }
    if current < 24 {
        // Inbox: things the user has to respond to (PR comment mentions and
        // replies). The lifecycle (open / snoozed / done) is local-only because
        // Azure DevOps has no API to mark a mention handled. A row is keyed by
        // the comment that raised it so re-scans never duplicate or reopen it.
        // `action_inbox_cursor` is the Inbox's own "last comment seen" marker per
        // PR, independent of `pr_comment_seen` (which belongs to notifications).
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS action_inbox_items(
                id              INTEGER PRIMARY KEY AUTOINCREMENT,
                org_id          TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
                kind            TEXT NOT NULL,
                subject_id      INTEGER NOT NULL,
                project_id      TEXT NOT NULL,
                project_name    TEXT NOT NULL,
                repository_id   TEXT NOT NULL DEFAULT '',
                repository_name TEXT NOT NULL DEFAULT '',
                thread_id       INTEGER NOT NULL DEFAULT 0,
                comment_id      INTEGER NOT NULL DEFAULT 0,
                title           TEXT NOT NULL,
                author          TEXT,
                snippet         TEXT,
                web_url         TEXT,
                state           TEXT NOT NULL DEFAULT 'open',
                snoozed_until   TEXT,
                detected_at     TEXT NOT NULL,
                done_at         TEXT,
                UNIQUE (org_id, kind, repository_id, subject_id, comment_id)
            );
            CREATE INDEX IF NOT EXISTS idx_action_inbox_state
                ON action_inbox_items(org_id, state, detected_at DESC);

            CREATE TABLE IF NOT EXISTS action_inbox_cursor(
                org_id               TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
                repository_id        TEXT NOT NULL,
                subject_id           INTEGER NOT NULL,
                last_seen_comment_id INTEGER NOT NULL,
                -- Free-form scan marker (work items: the ChangedDate last
                -- scanned, so unchanged items are not re-fetched).
                marker               TEXT,
                PRIMARY KEY (org_id, repository_id, subject_id)
            );

            PRAGMA user_version = 24;
            "#,
        )?;
    }
    if current < 25 {
        // Inbox: where a PR comment thread sits in the code, so a row can say
        // `File.cs:42` without loading the PR. Older rows are filled in by the
        // next PR sync while they are still open.
        let tx = conn.unchecked_transaction()?;
        for (column, kind) in [("file_path", "TEXT"), ("line", "INTEGER")] {
            if table_exists(&tx, "action_inbox_items")?
                && !table_column_exists(&tx, "action_inbox_items", column)?
            {
                tx.execute_batch(&format!(
                    "ALTER TABLE action_inbox_items ADD COLUMN {column} {kind};"
                ))?;
            }
        }
        tx.execute_batch("PRAGMA user_version = 25;")?;
        tx.commit()?;
    }
    if current < 26 {
        // Inbox: Claude Code's summary / recommendation per item.
        super::inbox_insight::migrate_v26(conn)?;
        conn.execute_batch("PRAGMA user_version = 26;")?;
    }
    if current < 27 {
        // Inbox: one row per PR thread / work item instead of per comment.
        super::inbox_threads::migrate_v27(conn)?;
        conn.execute_batch("PRAGMA user_version = 27;")?;
    }
    if current < 28 {
        // My Pull Requests reads the synced active PRs; the approval count and
        // reviewer total come from the reviewers the PR sync saw.
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS pr_reviewer_counts (
                org_id TEXT NOT NULL,
                repository_id TEXT NOT NULL,
                pull_request_id INTEGER NOT NULL,
                approvals INTEGER NOT NULL,
                reviewer_count INTEGER NOT NULL,
                PRIMARY KEY (org_id, repository_id, pull_request_id)
            );
            PRAGMA user_version = 28;",
        )?;
    }
    if current < 29 {
        super::merge_readiness::migrate_v29(conn)?;
    }
    if current < 30 {
        super::inbox_threads::migrate_v30(conn)?;
    }
    if current < 31 {
        // Inbox: "remind me if no one replies".
        super::reply_reminders::migrate_v31(conn)?;
    }
    if current < 32 {
        // Home Bot: Look around runs, suggestions, Orchestrator chat, workers.
        super::home_bot::migrate_v32(conn)?;
    }
    if current < 33 {
        super::home_bot::migrate_v33(conn)?;
    }
    if current < 34 {
        super::home_bot::migrate_v34(conn)?;
    }
    if current < 35 {
        // Work Item views: last result per query, shown while it reruns.
        super::work_item_view_cache::migrate_v35(conn)?;
    }
    if current < 36 {
        super::pr_comment_seen::migrate_v36(conn)?;
    }
    if current < 37 {
        super::inbox_item_identity::migrate_v37(conn)?;
    }
    if current < 38 {
        // My Reviews: the source branch tip, so a push marks the row Updated.
        if table_exists(conn, "review_pull_requests")?
            && !table_column_exists(conn, "review_pull_requests", "source_commit_id")?
        {
            conn.execute_batch(
                "ALTER TABLE review_pull_requests ADD COLUMN source_commit_id TEXT;",
            )?;
        }
        conn.execute_batch("PRAGMA user_version = 38;")?;
    }
    if current < 39 {
        // My Work Items: linked pull requests, for the state mark on each row.
        super::work_item_pull_requests::migrate_v39(conn)?;
    }
    if current < 40 {
        super::inbox_pipelines::migrate_v40(conn)?;
    }
    if current < 41 {
        let tx = conn.unchecked_transaction()?;
        tx.execute_batch("DROP TABLE IF EXISTS notifications;")?;
        if table_exists(&tx, "app_settings")? {
            tx.execute_batch(
                "DELETE FROM app_settings WHERE key IN (
                    'desktop_notifications_enabled', 'notification_content_preview_enabled',
                    'notify_work_item_assignments', 'notify_work_item_state_changes',
                    'notify_pr_review_requests', 'notify_pr_vote_resets', 'notify_pr_comment_replies',
                    'quiet_hours_enabled', 'quiet_hours_start', 'quiet_hours_end', 'notification_rules'
                );",
            )?;
        }
        // My Pull Requests still reads the ready flag.
        if table_column_exists(&tx, "pr_merge_readiness", "notified")? {
            tx.execute_batch("ALTER TABLE pr_merge_readiness DROP COLUMN notified;")?;
        }
        tx.pragma_update(None, "user_version", 41)?;
        tx.commit()?;
    }
    if current < 42 {
        super::search_fts::migrate_v42(conn)?;
    }
    if current < 43 {
        super::diff_cache::migrate_v43(conn)?;
    }
    Ok(())
}
