use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::error::Result;

use super::settings_kv::*;
use super::AppDatabase;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub review_result_folder_path: Option<String>,
    pub work_item_result_folder_path: Option<String>,
    pub show_window_hotkey: Option<String>,
    /// Shell command that starts Claude Code on an item's notes (`{target}`,
    /// `{id}`, `{notes}` placeholders). Run from the result folder.
    pub agent_command: Option<String>,
    /// The same for Codex.
    pub codex_command: Option<String>,
    /// Agent a request goes to unless the composer picks another: `codex`, or
    /// unset for Claude Code.
    pub default_agent: Option<String>,
    /// Lets DevDeck post the (signed) comments an agent proposes without the
    /// user approving each one.
    pub agent_auto_post_enabled: bool,
    /// Model each agent starts with (unset: the agent's own setting), and the
    /// extra models the Agent panel offers, comma-separated.
    pub claude_model: Option<String>,
    pub codex_model: Option<String>,
    pub claude_model_choices: Option<String>,
    pub codex_model_choices: Option<String>,
    /// One folder holding the repository clones (`{workspace}\{repo}`). The
    /// agent runs in the clone of the pull request's repository when it exists,
    /// else here; unset, it runs in the result folder.
    pub agent_workspace_path: Option<String>,
    /// After each PR / work item sync, Claude Code writes a summary, a
    /// recommended action and (when needed) a read-only investigation for new
    /// Inbox items. Off by default: it sends comment text to the model.
    pub inbox_insight_enabled: bool,
    /// Model for those summaries; unset means `sonnet`.
    pub inbox_insight_model: Option<String>,
    /// How many new Inbox items one sync writes notes for (1..=10).
    pub inbox_insight_max_per_sync: i64,
    /// After each sync, starts the agent (Agent notes `investigate`) on pull
    /// requests newly awaiting my review and work items newly assigned to me,
    /// up to `auto_agent_max_per_sync` per organization and sync. Off by default.
    pub auto_agent_enabled: bool,
    /// How many items that automatic run starts per organization and sync (1..=10).
    pub auto_agent_max_per_sync: i64,
    /// Minutes between checks for new items to hand to the agent (1..=1440).
    pub auto_agent_interval_minutes: i64,
    /// When a watched pipeline's latest run fails, starts the agent on an
    /// `investigate` request about it (the frontend watches pipelines and
    /// starts it). Off by default.
    pub auto_agent_pipelines_enabled: bool,
    pub read_only_validation_mode_enabled: bool,
    pub review_stale_threshold_days: i64,
    pub work_item_stale_threshold_days: i64,
    /// Master switch for the experimental section. Every `experimental_*` flag
    /// below is only in effect while this is true, so turning this off disables
    /// all experiments at once without losing the individual choices.
    pub experimental_features_enabled: bool,
    pub experimental_usage_stats: bool,
    pub experimental_retry_toasts: bool,
    pub experimental_diagnostics_export: bool,
    pub experimental_cross_org_summary: bool,
    pub experimental_auto_update_check: bool,
}

pub const DEFAULT_INBOX_INSIGHT_MAX_PER_SYNC: i64 = 3;
pub const DEFAULT_AUTO_AGENT_MAX_PER_SYNC: i64 = 10;
pub const MIN_AUTO_AGENT_MAX_PER_SYNC: i64 = 1;
pub const MAX_AUTO_AGENT_MAX_PER_SYNC: i64 = 10;
pub const DEFAULT_AUTO_AGENT_INTERVAL_MINUTES: i64 = 15;
pub const DEFAULT_REVIEW_STALE_THRESHOLD_DAYS: i64 = 3;
pub const REVIEW_STALE_THRESHOLD_DAY_OPTIONS: [i64; 4] = [2, 3, 5, 7];
pub const DEFAULT_WORK_ITEM_STALE_THRESHOLD_DAYS: i64 = 7;
pub const WORK_ITEM_STALE_THRESHOLD_DAY_OPTIONS: [i64; 3] = [7, 14, 30];

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            review_result_folder_path: None,
            work_item_result_folder_path: None,
            show_window_hotkey: None,
            agent_command: None,
            codex_command: None,
            default_agent: None,
            agent_auto_post_enabled: false,
            claude_model: None,
            codex_model: None,
            claude_model_choices: None,
            codex_model_choices: None,
            agent_workspace_path: None,
            inbox_insight_enabled: false,
            inbox_insight_model: None,
            inbox_insight_max_per_sync: DEFAULT_INBOX_INSIGHT_MAX_PER_SYNC,
            auto_agent_enabled: false,
            auto_agent_max_per_sync: DEFAULT_AUTO_AGENT_MAX_PER_SYNC,
            auto_agent_interval_minutes: DEFAULT_AUTO_AGENT_INTERVAL_MINUTES,
            auto_agent_pipelines_enabled: false,
            read_only_validation_mode_enabled: false,
            review_stale_threshold_days: DEFAULT_REVIEW_STALE_THRESHOLD_DAYS,
            work_item_stale_threshold_days: DEFAULT_WORK_ITEM_STALE_THRESHOLD_DAYS,
            experimental_features_enabled: false,
            experimental_usage_stats: false,
            experimental_retry_toasts: false,
            experimental_diagnostics_export: false,
            experimental_cross_org_summary: false,
            experimental_auto_update_check: false,
        }
    }
}

impl AppDatabase {
    pub fn get_app_settings(&self) -> Result<AppSettings> {
        let conn = self.open()?;
        let tx = conn.unchecked_transaction()?;
        get_app_settings(&tx)
    }

    pub fn update_app_settings(&self, settings: AppSettings) -> Result<AppSettings> {
        let conn = self.open()?;
        update_app_settings(&conn, settings)
    }

    /// The id of the connection the app is currently pointed at. `None` until one
    /// is chosen (the app then defaults to the first connection).
    pub fn get_active_organization_id(&self) -> Result<Option<String>> {
        let conn = self.open()?;
        get_setting(&conn, "active_organization_id")
    }

    pub fn set_active_organization_id(&self, id: Option<&str>) -> Result<()> {
        let conn = self.open()?;
        set_setting(&conn, "active_organization_id", id)
    }
}

pub(crate) fn get_app_settings(conn: &Connection) -> Result<AppSettings> {
    Ok(AppSettings {
        review_result_folder_path: get_setting(conn, "review_result_folder_path")?,
        work_item_result_folder_path: get_setting(conn, "work_item_result_folder_path")?,
        show_window_hotkey: get_setting(conn, "show_window_hotkey")?,
        agent_command: get_setting(conn, "agent_command")?,
        codex_command: get_setting(conn, "codex_command")?,
        default_agent: get_setting(conn, "default_agent")?,
        claude_model: get_setting(conn, "claude_model")?,
        codex_model: get_setting(conn, "codex_model")?,
        claude_model_choices: get_setting(conn, "claude_model_choices")?,
        codex_model_choices: get_setting(conn, "codex_model_choices")?,
        agent_workspace_path: get_setting(conn, "agent_workspace_path")?,
        agent_auto_post_enabled: get_bool_setting(conn, "agent_auto_post_enabled", false)?,
        inbox_insight_enabled: get_bool_setting(conn, "inbox_insight_enabled", false)?,
        inbox_insight_model: get_setting(conn, "inbox_insight_model")?,
        inbox_insight_max_per_sync: get_setting(conn, "inbox_insight_max_per_sync")?
            .and_then(|raw| raw.trim().parse::<i64>().ok())
            .map(clamp_inbox_insight_max_per_sync)
            .unwrap_or(DEFAULT_INBOX_INSIGHT_MAX_PER_SYNC),
        auto_agent_enabled: get_bool_setting(conn, "auto_agent_enabled", false)?,
        auto_agent_max_per_sync: get_setting(conn, "auto_agent_max_per_sync")?
            .and_then(|raw| raw.trim().parse::<i64>().ok())
            .map(clamp_auto_agent_max_per_sync)
            .unwrap_or(DEFAULT_AUTO_AGENT_MAX_PER_SYNC),
        auto_agent_interval_minutes: get_setting(conn, "auto_agent_interval_minutes")?
            .and_then(|raw| raw.trim().parse::<i64>().ok())
            .map(clamp_auto_agent_interval_minutes)
            .unwrap_or(DEFAULT_AUTO_AGENT_INTERVAL_MINUTES),
        auto_agent_pipelines_enabled: get_bool_setting(
            conn,
            "auto_agent_pipelines_enabled",
            false,
        )?,
        read_only_validation_mode_enabled: get_bool_setting(
            conn,
            "read_only_validation_mode_enabled",
            false,
        )?,
        review_stale_threshold_days: get_review_stale_threshold_days(conn)?,
        work_item_stale_threshold_days: get_work_item_stale_threshold_days(conn)?,
        experimental_features_enabled: get_bool_setting(
            conn,
            "experimental_features_enabled",
            false,
        )?,
        experimental_usage_stats: get_bool_setting(conn, "experimental_usage_stats", false)?,
        experimental_retry_toasts: get_bool_setting(conn, "experimental_retry_toasts", false)?,
        experimental_diagnostics_export: get_bool_setting(
            conn,
            "experimental_diagnostics_export",
            false,
        )?,
        experimental_cross_org_summary: get_bool_setting(
            conn,
            "experimental_cross_org_summary",
            false,
        )?,
        experimental_auto_update_check: get_bool_setting(
            conn,
            "experimental_auto_update_check",
            false,
        )?,
    })
}

pub fn clamp_inbox_insight_max_per_sync(value: i64) -> i64 {
    value.clamp(1, 10)
}

pub fn clamp_auto_agent_max_per_sync(value: i64) -> i64 {
    value.clamp(MIN_AUTO_AGENT_MAX_PER_SYNC, MAX_AUTO_AGENT_MAX_PER_SYNC)
}

pub fn clamp_auto_agent_interval_minutes(value: i64) -> i64 {
    value.clamp(1, 1440)
}

pub(crate) fn update_app_settings(conn: &Connection, settings: AppSettings) -> Result<AppSettings> {
    let tx = conn.unchecked_transaction()?;
    let conn = &tx;
    set_setting(
        conn,
        "review_result_folder_path",
        settings.review_result_folder_path.as_deref(),
    )?;
    set_setting(
        conn,
        "work_item_result_folder_path",
        settings.work_item_result_folder_path.as_deref(),
    )?;
    set_setting(
        conn,
        "show_window_hotkey",
        settings.show_window_hotkey.as_deref(),
    )?;
    set_setting(conn, "agent_command", settings.agent_command.as_deref())?;
    set_setting(conn, "codex_command", settings.codex_command.as_deref())?;
    set_setting(conn, "default_agent", settings.default_agent.as_deref())?;
    for (key, value) in [
        ("claude_model", &settings.claude_model),
        ("codex_model", &settings.codex_model),
        ("claude_model_choices", &settings.claude_model_choices),
        ("codex_model_choices", &settings.codex_model_choices),
        ("inbox_insight_model", &settings.inbox_insight_model),
    ] {
        set_setting(conn, key, value.as_deref())?;
    }
    set_setting(
        conn,
        "agent_workspace_path",
        settings.agent_workspace_path.as_deref(),
    )?;
    set_bool_setting(
        conn,
        "agent_auto_post_enabled",
        settings.agent_auto_post_enabled,
    )?;
    set_bool_setting(
        conn,
        "inbox_insight_enabled",
        settings.inbox_insight_enabled,
    )?;
    set_setting(
        conn,
        "inbox_insight_max_per_sync",
        Some(&clamp_inbox_insight_max_per_sync(settings.inbox_insight_max_per_sync).to_string()),
    )?;
    set_bool_setting(conn, "auto_agent_enabled", settings.auto_agent_enabled)?;
    set_setting(
        conn,
        "auto_agent_max_per_sync",
        Some(&clamp_auto_agent_max_per_sync(settings.auto_agent_max_per_sync).to_string()),
    )?;
    set_setting(
        conn,
        "auto_agent_interval_minutes",
        Some(&clamp_auto_agent_interval_minutes(settings.auto_agent_interval_minutes).to_string()),
    )?;
    set_bool_setting(
        conn,
        "auto_agent_pipelines_enabled",
        settings.auto_agent_pipelines_enabled,
    )?;
    set_setting(conn, "auto_agent_approval_enabled", None)?;
    set_bool_setting(
        conn,
        "read_only_validation_mode_enabled",
        settings.read_only_validation_mode_enabled,
    )?;
    let stale_days =
        if REVIEW_STALE_THRESHOLD_DAY_OPTIONS.contains(&settings.review_stale_threshold_days) {
            settings.review_stale_threshold_days
        } else {
            DEFAULT_REVIEW_STALE_THRESHOLD_DAYS
        };
    set_setting(
        conn,
        "review_stale_threshold_days",
        Some(&stale_days.to_string()),
    )?;
    let work_item_stale_days = if WORK_ITEM_STALE_THRESHOLD_DAY_OPTIONS
        .contains(&settings.work_item_stale_threshold_days)
    {
        settings.work_item_stale_threshold_days
    } else {
        DEFAULT_WORK_ITEM_STALE_THRESHOLD_DAYS
    };
    set_setting(
        conn,
        "work_item_stale_threshold_days",
        Some(&work_item_stale_days.to_string()),
    )?;
    set_bool_setting(
        conn,
        "experimental_features_enabled",
        settings.experimental_features_enabled,
    )?;
    set_bool_setting(
        conn,
        "experimental_usage_stats",
        settings.experimental_usage_stats,
    )?;
    set_bool_setting(
        conn,
        "experimental_retry_toasts",
        settings.experimental_retry_toasts,
    )?;
    set_bool_setting(
        conn,
        "experimental_diagnostics_export",
        settings.experimental_diagnostics_export,
    )?;
    set_bool_setting(
        conn,
        "experimental_cross_org_summary",
        settings.experimental_cross_org_summary,
    )?;
    set_bool_setting(
        conn,
        "experimental_auto_update_check",
        settings.experimental_auto_update_check,
    )?;
    let saved = get_app_settings(conn)?;
    tx.commit()?;
    Ok(saved)
}
