use rusqlite::{Connection, OptionalExtension, Transaction, TransactionBehavior};

use crate::error::{AppError, Result};

use super::inbox_threads::COMMENT_KINDS_SQL;

pub(super) fn migrate_v37(conn: &Connection) -> Result<()> {
    // The old uniqueness rule is a table constraint. Rebuild the table while
    // keeping related insight rows, then check the references before committing.
    conn.pragma_update(None, "foreign_keys", "OFF")?;
    let rebuilt = rebuild_inbox_items(conn);
    let enabled = conn.pragma_update(None, "foreign_keys", "ON");
    rebuilt?;
    enabled?;
    Ok(())
}

fn rebuild_inbox_items(conn: &Connection) -> Result<()> {
    let tx = Transaction::new_unchecked(conn, TransactionBehavior::Immediate)?;
    let sequence: Option<i64> = tx
        .query_row(
            "SELECT seq FROM sqlite_sequence WHERE name = 'action_inbox_items'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    tx.execute_batch(
        "CREATE TABLE action_inbox_items_v37 (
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
            file_path       TEXT,
            line            INTEGER,
            hit_count       INTEGER NOT NULL DEFAULT 1,
            UNIQUE (org_id, kind, repository_id, subject_id, thread_id, comment_id)
        );
        INSERT INTO action_inbox_items_v37
            (id, org_id, kind, subject_id, project_id, project_name, repository_id, repository_name,
             thread_id, comment_id, title, author, snippet, web_url, state, snoozed_until,
             detected_at, done_at, file_path, line, hit_count)
        SELECT id, org_id, kind, subject_id, project_id, project_name, repository_id, repository_name,
               thread_id, comment_id, title, author, snippet, web_url, state, snoozed_until,
               detected_at, done_at, file_path, line, hit_count
          FROM action_inbox_items;
        DROP TABLE action_inbox_items;
        ALTER TABLE action_inbox_items_v37 RENAME TO action_inbox_items;
        CREATE INDEX idx_action_inbox_state ON action_inbox_items(org_id, state, detected_at DESC);",
    )?;
    tx.execute_batch(&format!(
        "CREATE UNIQUE INDEX idx_action_inbox_conversation
         ON action_inbox_items(org_id, repository_id, subject_id, thread_id)
         WHERE kind IN {COMMENT_KINDS_SQL};"
    ))?;
    if let Some(sequence) = sequence {
        let retained = tx.execute(
            "UPDATE sqlite_sequence SET seq = MAX(seq, ?1) WHERE name = 'action_inbox_items'",
            [sequence],
        )?;
        if retained == 0 {
            tx.execute(
                "INSERT INTO sqlite_sequence(name, seq) VALUES ('action_inbox_items', ?1)",
                [sequence],
            )?;
        }
    }
    let broken_reference = tx
        .query_row(
            "SELECT 1 FROM pragma_foreign_key_check('action_inbox_items')
         UNION ALL SELECT 1 FROM pragma_foreign_key_check('action_inbox_insights') LIMIT 1",
            [],
            |_| Ok(()),
        )
        .optional()?
        .is_some();
    if broken_reference {
        return Err(AppError::Database(
            "Inbox migration found an invalid reference".into(),
        ));
    }
    tx.pragma_update(None, "user_version", 37)?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::super::{migrate, test_support::make_org_draft, upsert_organization};
    use super::*;

    #[test]
    fn upgrade_preserves_items_insights_and_the_id_sequence() {
        let conn = Connection::open_in_memory().unwrap();
        migrate(&conn).unwrap();
        upsert_organization(&conn, make_org_draft("org")).unwrap();
        conn.execute_batch(
            "PRAGMA user_version = 36;
             CREATE UNIQUE INDEX legacy_item_identity
                 ON action_inbox_items(org_id, kind, repository_id, subject_id, comment_id);
             INSERT INTO action_inbox_items
                 (id, org_id, kind, subject_id, project_id, project_name, repository_id, thread_id,
                  comment_id, title, state, snoozed_until, detected_at, hit_count)
             VALUES (5, 'org', 'pr_mention', 7, 'p', 'Platform', 'r', 3,
                     1, 'Review', 'snoozed', '2026-12-03', '2026-12-02', 2),
                    (99, 'org', 'pr_mention', 8, 'p', 'Platform', 'r', 4,
                     1, 'Removed', 'done', NULL, '2026-12-02', 1);
             INSERT INTO action_inbox_insights(item_id, status, reason, updated_at)
                  VALUES (5, 'ready', 'Review required', '2026-12-02');
             DELETE FROM action_inbox_items WHERE id = 99;",
        )
        .unwrap();

        migrate(&conn).unwrap();
        let stored: (String, String, i64, String) = conn
            .query_row(
                "SELECT state, snoozed_until, hit_count, reason
             FROM action_inbox_items JOIN action_inbox_insights ON item_id = id WHERE id = 5",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .unwrap();
        assert_eq!(
            stored,
            (
                "snoozed".into(),
                "2026-12-03".into(),
                2,
                "Review required".into()
            )
        );
        conn.execute(
            "INSERT INTO action_inbox_items
                 (org_id, kind, subject_id, project_id, project_name, repository_id, thread_id, comment_id, title, detected_at)
             VALUES ('org', 'pr_mention', 7, 'p', 'Platform', 'r', 9, 1, 'Review', '2026-12-02')",
            [],
        ).unwrap();
        assert!(conn.last_insert_rowid() > 99);
        conn.execute("DELETE FROM action_inbox_items WHERE id = 5", [])
            .unwrap();
        let insights: i64 = conn
            .query_row("SELECT COUNT(*) FROM action_inbox_insights", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(insights, 0);
    }
}
