use std::str::FromStr;

mod agent_notes;
mod app_state;
mod auth;
mod auto_agent;
mod cache_epoch;
mod commands;
mod db;
mod dev_overrides;
mod diagnostics;
mod error;
mod github;
mod home_bot;
mod inbox_insight;
#[cfg(test)]
mod ipc_contract;
mod orgs;
mod pipelines;
mod pr_review;
mod project_info;
mod projects;
mod providers;
mod prs;
mod repos;
mod search;
mod secrets;
mod settings;
mod shared_cache;
mod snooze;
mod sync;
mod wiki;
mod work_items;

use agent_notes::AgentNoteService;
use app_state::AppState;
use db::AppDatabase;
use error::{AppError, Result};
use orgs::OrganizationService;
use pipelines::PipelineService;
use pr_review::PrReviewService;
use project_info::ProjectInfoService;
use prs::PullRequestService;
use repos::RepoService;
use secrets::SecretStore;
use settings::SettingsService;
use snooze::SnoozeService;
use sync::SyncRunner;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use wiki::WikiService;
use work_items::WorkItemService;

pub(crate) fn save_with_show_window_hotkey<T>(
    app: &AppHandle,
    previous: Option<&str>,
    hotkey: Option<&str>,
    save: impl FnOnce() -> Result<T>,
) -> Result<T> {
    let unchanged = previous.map(str::trim) == hotkey.map(str::trim);
    let shortcut = match parse_show_window_hotkey(hotkey) {
        Ok(shortcut) => shortcut,
        Err(error) if unchanged => {
            tracing::warn!(%error, "could not re-register the show window hotkey");
            return save();
        }
        Err(error) => return Err(error),
    };
    let shortcuts = app.global_shortcut();
    let previous = parse_show_window_hotkey(previous)
        .ok()
        .flatten()
        .filter(|key| shortcuts.is_registered(*key));
    let map_error =
        |error: tauri_plugin_global_shortcut::Error| AppError::InvalidInput(error.to_string());

    change_hotkey_and_save(
        previous,
        shortcut,
        unchanged,
        |key| shortcuts.register(key).map_err(map_error),
        |key| shortcuts.unregister(key).map_err(map_error),
        save,
    )
}

fn change_hotkey_and_save<T>(
    previous: Option<Shortcut>,
    shortcut: Option<Shortcut>,
    unchanged: bool,
    mut register: impl FnMut(Shortcut) -> Result<()>,
    mut unregister: impl FnMut(Shortcut) -> Result<()>,
    save: impl FnOnce() -> Result<T>,
) -> Result<T> {
    match apply_hotkey_change(previous, shortcut, &mut register, &mut unregister) {
        Err(error) if unchanged => {
            tracing::warn!(%error, "could not re-register the show window hotkey");
            return save();
        }
        other => other?,
    }
    save().inspect_err(|_| {
        if previous == shortcut {
            return;
        }
        if let Some(key) = shortcut {
            if let Err(error) = unregister(key) {
                tracing::warn!(%error, "could not remove the unsaved show window hotkey");
            }
        }
        if let Some(key) = previous {
            if let Err(error) = register(key) {
                tracing::warn!(%error, "could not restore the previous show window hotkey");
            }
        }
    })
}

fn apply_hotkey_change(
    previous: Option<Shortcut>,
    shortcut: Option<Shortcut>,
    mut register: impl FnMut(Shortcut) -> Result<()>,
    mut unregister: impl FnMut(Shortcut) -> Result<()>,
) -> Result<()> {
    if previous == shortcut {
        return Ok(());
    }
    if let Some(shortcut) = shortcut {
        register(shortcut)?;
    }
    let Some(previous) = previous else {
        return Ok(());
    };
    unregister(previous).inspect_err(|_| {
        if let Some(shortcut) = shortcut {
            if let Err(error) = unregister(shortcut) {
                tracing::warn!(%error, "could not roll back the new show window hotkey");
            }
        }
    })
}

fn parse_show_window_hotkey(hotkey: Option<&str>) -> Result<Option<Shortcut>> {
    let Some(hotkey) = hotkey.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    Shortcut::from_str(hotkey)
        .map(Some)
        .map_err(|error| AppError::InvalidInput(format!("show window hotkey is invalid: {error}")))
}

fn show_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Without this, a panic during startup leaves only a blank window and no
    // trace of why. Print it to stderr (visible under `tauri dev` / a console
    // build) before the default hook aborts.
    std::panic::set_hook(Box::new(|info| {
        eprintln!("DevDeck panic: {info}");
    }));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        show_main_window(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            // Surface setup failures (e.g. a failed DB migration) to stderr;
            // otherwise the window stays blank with no clue why state was never
            // managed and every command fails.
            let app_data_dir = match dev_overrides::data_dir() {
                Some(dir) => {
                    std::fs::create_dir_all(&dir)?;
                    dir
                }
                None => app.path().app_data_dir().inspect_err(|e| {
                    eprintln!("DevDeck setup failed (app_data_dir): {e}");
                })?,
            };
            let db = AppDatabase::new(app_data_dir.join("azdodeck.sqlite3"));
            db.initialize().inspect_err(|e| {
                eprintln!("DevDeck setup failed (db.initialize): {e}");
            })?;
            // A summary cut short by the last exit is written again.
            if let Err(e) = db.clear_pending_inbox_insights() {
                tracing::warn!(error = ?e, "could not reset pending inbox insights");
            }
            let settings = db.get_app_settings().inspect_err(|e| {
                eprintln!("DevDeck setup failed (get_app_settings): {e}");
            })?;
            // The hotkey is a convenience: registering it fails outside an
            // interactive desktop session (os error 1459), and that must not
            // stop the app from starting.
            if let Err(e) = save_with_show_window_hotkey(
                app.handle(),
                None,
                settings.show_window_hotkey.as_deref(),
                || Ok(()),
            ) {
                eprintln!("DevDeck: show window hotkey is unavailable: {e}");
                tracing::warn!(error = ?e, "could not register the show window hotkey");
            }
            // Move notes older versions kept in the result folders and refresh
            // the agent notes guide so existing result folders pick up format
            // changes without re-saving Settings.
            settings::prepare_agent_notes(&settings, &agent_notes::notes_root(&db));
            let (sync_tx, sync_rx) = SyncRunner::channel();
            app.manage(AppState {
                db: db.clone(),
                organizations: OrganizationService::new(db.clone(), SecretStore),
                pull_requests: PullRequestService::new(db.clone(), SecretStore),
                pr_review: PrReviewService::new(db.clone(), SecretStore),
                work_items: WorkItemService::new(db.clone(), SecretStore),
                pipelines: PipelineService::new(db.clone(), SecretStore),
                repos: RepoService::new(db.clone(), SecretStore),
                wiki: WikiService::new(db.clone(), SecretStore),
                project_info: ProjectInfoService::new(db.clone(), SecretStore),
                settings: SettingsService::new(db.clone()),
                agent_notes: AgentNoteService::new(db.clone()),
                snooze: SnoozeService::new(db.clone()),
                sync_trigger: sync_tx,
                active_provider: std::sync::Arc::new(tokio::sync::RwLock::new(None)),
            });
            let handle = app.handle().clone();
            let notifier: home_bot::Notifier = std::sync::Arc::new(move || {
                let _ = tauri::Emitter::emit(&handle, "home:updated", serde_json::json!({}));
            });
            let home_bot = home_bot::HomeBot::new(db.clone(), Some(notifier));
            home_bot.start();
            app.manage(home_bot);
            tauri::async_runtime::spawn(
                SyncRunner::new(db, SecretStore).run(app.handle().clone(), sync_rx),
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::orgs::list_organizations,
            commands::settings::get_app_settings,
            commands::settings::update_app_settings,
            commands::settings::get_review_result_preview,
            commands::settings::get_work_item_result_preview,
            commands::settings::list_result_item_ids,
            commands::agent_notes::list_agent_notes,
            commands::agent_notes::create_agent_note,
            commands::agent_notes::delete_agent_note,
            commands::agent_notes::reply_agent_note,
            commands::agent_notes::update_agent_note,
            commands::agent_notes::set_agent_note_status,
            commands::agent_notes::restore_agent_note,
            commands::agent_notes::submit_agent_note_drafts,
            commands::agent_notes::summarize_agent_notes,
            commands::agent_notes::run_agent,
            commands::agent_notes::post_agent_comment,
            commands::agent_notes::list_agent_asks,
            commands::auto_queue::list_auto_queue,
            commands::auto_queue::get_auto_queue_preview,
            commands::auto_queue::run_auto_queue,
            commands::auto_queue::run_assigned_work_item_investigations,
            commands::auto_queue::run_work_item_investigations,
            commands::auto_queue::list_agent_work,
            commands::home_bot::get_home_bot,
            commands::home_bot::run_home_look_now,
            commands::home_bot::mark_home_seen,
            commands::home_bot::dismiss_home_suggestion,
            commands::home_bot::start_home_suggestion,
            commands::home_bot::save_home_bot_settings,
            commands::home_bot::save_home_pipelines,
            commands::home_bot::clear_home_dismissed,
            commands::home_bot::count_home_dismissed,
            commands::home_bot::get_home_chat,
            commands::home_bot::send_home_message,
            commands::home_bot::new_home_chat,
            commands::home_bot::stop_home_worker,
            commands::auto_queue::start_pipeline_investigation,
            commands::auto_queue::read_agent_work_log,
            commands::auto_queue::retry_agent_work,
            commands::auto_queue::set_agent_work_excluded,
            commands::settings::list_sync_states,
            commands::settings::export_diagnostics,
            commands::snooze::snooze_item,
            commands::snooze::unsnooze_item,
            commands::snooze::list_snoozed_items,
            commands::orgs::delete_organization,
            commands::orgs::add_pat_organization,
            commands::orgs::add_azure_cli_organization,
            commands::orgs::add_github_organization,
            commands::orgs::get_active_organization,
            commands::orgs::set_active_organization,
            commands::orgs::get_provider_capabilities,
            commands::prs::search_pull_requests,
            commands::prs::stop_pull_request_search,
            commands::prs::list_my_review_pull_requests,
            commands::prs::list_my_created_pull_requests,
            commands::pr_review::get_pull_request_review,
            commands::pr_review::list_pull_request_changes,
            commands::pr_review::list_pull_request_changes_since,
            commands::pr_review::list_pull_request_policies,
            commands::pr_review::get_pull_request_file_diff,
            commands::pr_review::list_pull_request_commits,
            commands::pr_review::list_pull_request_work_items,
            commands::pr_review::post_pull_request_comment,
            commands::pr_review::upload_comment_image,
            commands::pr_review::set_pull_request_thread_status,
            commands::pr_review::submit_pull_request_vote,
            commands::pr_review::update_pull_request,
            commands::pr_review::set_pull_request_reviewer_required,
            commands::pr_review::add_pull_request_label,
            commands::pr_review::remove_pull_request_label,
            commands::pr_review::add_pull_request_reviewer,
            commands::pr_review::remove_pull_request_reviewer,
            commands::pr_review::update_pull_request_details,
            commands::pr_review::search_pull_request_mentions,
            commands::pr_review::edit_pull_request_comment,
            commands::pr_review::delete_pull_request_comment,
            commands::search::search_all,
            commands::work_items::search_work_items,
            commands::work_items::list_my_work_items,
            commands::work_items::list_work_item_projects,
            commands::work_items::run_work_item_query,
            commands::work_items::get_cached_work_item_query,
            commands::work_items::count_work_item_query,
            commands::work_items::get_work_item_preview,
            commands::work_items::get_linked_pull_request_status,
            commands::work_items::search_work_item_mentions,
            commands::work_items::resolve_mention_identities,
            commands::work_items::record_mention_interaction,
            commands::work_items::record_assignee_interaction,
            commands::work_items::search_work_item_assignees,
            commands::work_items::fetch_work_item_image,
            commands::work_items::add_work_item_comment,
            commands::work_items::add_work_item_link,
            commands::work_items::remove_work_item_link,
            commands::work_items::delete_work_item_comment,
            commands::work_items::update_work_item_comment,
            commands::work_items::set_work_item_comment_reaction,
            commands::work_items::update_work_item_fields,
            commands::work_items::create_work_item,
            commands::work_items::create_work_item_branch,
            commands::work_items::get_work_item_summaries,
            commands::work_items::list_work_item_updates,
            commands::work_items::list_work_item_field_allowed_values,
            commands::work_items::list_work_item_type_states,
            commands::work_items::list_work_item_types,
            commands::work_items::list_work_item_fields,
            commands::work_items::list_classification_nodes,
            commands::work_items::get_saved_query,
            commands::work_items::list_project_queries,
            commands::work_items::follow_work_item,
            commands::work_items::unfollow_work_item,
            commands::work_items::list_followed_work_items,
            commands::work_items::set_work_items_state,
            commands::work_items::assign_work_items,
            commands::work_items::set_work_items_priority,
            commands::work_items::set_work_items_tags,
            commands::wiki::search_wiki,
            commands::wiki::get_wiki_page,
            commands::project_info::list_project_teams,
            commands::project_info::list_service_connections,
            commands::project_info::list_service_hooks,
            commands::repos::list_repositories,
            commands::repos::list_repo_branches,
            commands::pipelines::list_pipeline_projects,
            commands::pipelines::list_pipeline_runs,
            commands::pipelines::list_pipeline_definitions,
            commands::pipelines::get_pipeline_run,
            commands::pipelines::list_pipeline_artifacts,
            commands::pipelines::list_pipeline_test_results,
            commands::pipelines::list_flaky_tests,
            commands::pipelines::get_pipeline_definition,
            commands::pipelines::update_pipeline_definition,
            commands::pipelines::get_pipeline_run_log_tail,
            commands::pipelines::rerun_pipeline_run,
            commands::pipelines::queue_pipeline_run,
            commands::pipelines::retry_pipeline_stage,
            commands::pipelines::cancel_pipeline_run,
            commands::pipelines::list_pipeline_approvals,
            commands::pipelines::update_pipeline_approval,
            commands::sync::trigger_sync,
            commands::notifications::list_notifications,
            commands::notifications::get_unread_notifications_count,
            commands::notifications::mark_notifications_read,
            commands::notifications::mark_all_notifications_read,
            commands::notifications::record_notification,
            commands::action_inbox::list_action_inbox_items,
            commands::action_inbox::get_action_inbox_counts,
            commands::action_inbox::set_action_inbox_item_state,
            commands::action_inbox::generate_action_inbox_insight,
            commands::action_inbox::set_reply_reminder,
            commands::action_inbox::list_reply_reminders,
            commands::action_inbox::clear_reply_reminder
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_show_window_hotkey_validates_before_registration_changes() {
        assert!(parse_show_window_hotkey(Some("Ctrl+Alt+D"))
            .unwrap()
            .is_some());
        assert!(parse_show_window_hotkey(Some("   ")).unwrap().is_none());
        assert!(parse_show_window_hotkey(Some("not a shortcut")).is_err());
    }

    #[test]
    fn rejected_shortcut_keeps_the_old_shortcut_registered() {
        let old = Shortcut::from_str("Ctrl+Alt+D").unwrap();
        let unavailable = Shortcut::from_str("Ctrl+Alt+F").unwrap();
        let mut registered = Some(old);
        let result = apply_hotkey_change(
            Some(old),
            Some(unavailable),
            |_| Err(AppError::InvalidInput("Shortcut is in use".into())),
            |key| {
                assert_eq!(registered, Some(key));
                registered = None;
                Ok(())
            },
        );
        assert!(result.is_err());
        assert_eq!(registered, Some(old));
    }

    #[test]
    fn failed_settings_write_restores_the_old_shortcut() {
        let old = Shortcut::from_str("Ctrl+Alt+D").unwrap();
        let new = Shortcut::from_str("Ctrl+Alt+F").unwrap();
        let registered = std::cell::RefCell::new(std::collections::HashSet::from([old.id()]));
        let save: Result<()> = change_hotkey_and_save(
            Some(old),
            Some(new),
            false,
            |key| {
                registered.borrow_mut().insert(key.id());
                Ok(())
            },
            |key| {
                registered.borrow_mut().remove(&key.id());
                Ok(())
            },
            || Err(AppError::Database("Settings are unavailable".into())),
        );
        assert!(save.is_err());
        assert_eq!(
            registered.into_inner(),
            std::collections::HashSet::from([old.id()])
        );
    }

    #[test]
    fn successful_shortcut_change_registers_the_replacement_before_releasing_the_old_key() {
        let old = Shortcut::from_str("Ctrl+Alt+D").unwrap();
        let new = Shortcut::from_str("Ctrl+Alt+F").unwrap();
        let registered = std::cell::RefCell::new(std::collections::HashSet::from([old.id()]));
        apply_hotkey_change(
            Some(old),
            Some(new),
            |key| {
                assert!(registered.borrow().contains(&old.id()));
                registered.borrow_mut().insert(key.id());
                Ok(())
            },
            |key| {
                registered.borrow_mut().remove(&key.id());
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(
            registered.into_inner(),
            std::collections::HashSet::from([new.id()])
        );
    }
}
