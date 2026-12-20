use std::str::FromStr;

use tauri_plugin_global_shortcut::Shortcut;

use crate::error::{AppError, Result};
use crate::{apply_hotkey_change, change_hotkey_and_save, parse_show_window_hotkey};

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
    let set = std::cell::RefCell::new(std::collections::HashSet::from([old.id()]));
    let save: Result<()> = change_hotkey_and_save(
        Some(old),
        Some(new),
        false,
        |key| {
            set.borrow_mut().insert(key.id());
            Ok(())
        },
        |key| {
            set.borrow_mut().remove(&key.id());
            Ok(())
        },
        || Err(AppError::Database("Settings are unavailable".into())),
    );
    assert!(save.is_err());
    assert_eq!(set.into_inner(), [old.id()].into());
}

#[test]
fn successful_shortcut_change_registers_the_replacement_before_releasing_the_old_key() {
    let old = Shortcut::from_str("Ctrl+Alt+D").unwrap();
    let new = Shortcut::from_str("Ctrl+Alt+F").unwrap();
    let set = std::cell::RefCell::new(std::collections::HashSet::from([old.id()]));
    apply_hotkey_change(
        Some(old),
        Some(new),
        |key| {
            assert!(set.borrow().contains(&old.id()));
            set.borrow_mut().insert(key.id());
            Ok(())
        },
        |key| {
            set.borrow_mut().remove(&key.id());
            Ok(())
        },
    )
    .unwrap();
    assert_eq!(set.into_inner(), [new.id()].into());
}
