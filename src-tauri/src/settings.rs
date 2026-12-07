//! Settings, UI state and the two histories as plain JSON files owned by Rust:
//! hand-repairable, and patched per field so windows can't undo each other.
//! Held in memory, broadcast, written back debounced; webviews get a boot snapshot.

use serde::Serialize;
use serde_json::{json, Map, Value};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub(crate) use files::settings::chat_history;
pub(crate) use files::settings::*;

mod app;
#[cfg(desktop)]
pub mod outside;
pub(crate) use app::*;
mod window_background;
pub(crate) use window_background::*;
mod ai_records;

#[derive(Serialize)]
#[cfg_attr(test, derive(specta::Type))]
pub struct Snapshot {
    value: Value,
    rev: u64,
}

#[derive(Serialize, Clone)]
struct SettingsChanged {
    rev: u64,
    patch: Map<String, Value>,
    from: String,
}

/// The live settings, for a window to correct its boot snapshot with.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn settings_get() -> Snapshot {
    let stores = live();
    let (value, rev) = stores.settings.snapshot();
    Snapshot { value, rev }
}

/// Changes the given top-level settings fields and tells every window
/// ("settings-changed").
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn settings_patch(
    app: AppHandle,
    window: tauri::WebviewWindow,
    #[cfg_attr(mobile, allow(unused_mut))] mut patch: Map<String, Value>,
) -> u64 {
    let stores = live();
    // MCP servers' secrets go to the key store before any window hears them.
    #[cfg(desktop)]
    if let Some(servers) = patch.get_mut(crate::mcp::SERVERS_KEY) {
        crate::mcp::secrets::seal(&app, servers);
    }
    let rev = stores.patch_settings(&patch);
    settings_took(&app, stores, &patch);
    emit_to_all(
        &app,
        "settings-changed",
        SettingsChanged {
            rev,
            patch,
            from: window.label().to_string(),
        },
    );
    rev
}

/// What follows a change to the settings outside the windows: the app's
/// theme, the proxy, background mode's tray (its setting and the UI
/// language).
pub(crate) fn settings_took(app: &AppHandle, stores: &Stores, patch: &Map<String, Value>) {
    if patch.contains_key("theme") || patch.contains_key("themeId") {
        theme_changed(app);
    }
    if proxy_keys_changed(patch) {
        proxy_changed(&stores.settings.snapshot().0);
    }
    #[cfg(desktop)]
    if patch.contains_key(crate::background::ENABLED_SETTING) {
        crate::background::apply(app, crate::background::Change::Settings);
    } else if patch.contains_key("language") {
        crate::background::apply(app, crate::background::Change::Language);
    }
}

/// Writes out the frontend's defaults for missing settings fields, never over a
/// set one, and answers with the live settings for the window to adopt.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn settings_fill_defaults(
    app: AppHandle,
    window: tauri::WebviewWindow,
    defaults: Map<String, Value>,
) -> Snapshot {
    let stores = live();
    if let Some((patch, rev)) = stores.fill_missing_settings(&defaults) {
        emit_to_all(
            &app,
            "settings-changed",
            SettingsChanged {
                rev,
                patch,
                from: window.label().to_string(),
            },
        );
    }
    let (value, rev) = stores.settings.snapshot();
    Snapshot { value, rev }
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ui_state_get() -> Value {
    let stores = live();
    stores.ui_state.snapshot().0
}

/// Same top-level merge as settings. Not broadcast: remembered for the next
/// window or launch only. An imported theme's chrome lands after the
/// settings that picked it: the windows' backgrounds follow it then.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ui_state_patch(app: AppHandle, patch: Map<String, Value>) {
    let stores = live();
    stores.ui_state.patch(&patch);
    if patch.contains_key("themeChrome") {
        theme_changed(&app);
    }
}

#[derive(Serialize, Clone)]
#[serde(tag = "type", rename_all = "camelCase")]
enum HistoryOp {
    Upsert {
        entry: Value,
    },
    Remove {
        key: String,
    },
    Clear,
    /// The whole list changed (a document's conversations moved) - fetch
    /// it again.
    Reload,
}

#[derive(Serialize, Clone)]
struct HistoryChanged {
    kind: HistoryKind,
    op: HistoryOp,
    from: String,
}

/// The clipboard entries, or the chat history's index: each conversation's
/// summary without its turns (`chat_history_get` has those).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn history_list(kind: HistoryKind) -> Value {
    let stores = live();
    match kind {
        HistoryKind::Chat => stores.chat.list(),
        HistoryKind::Clipboard => stores.clipboard.snapshot().0,
    }
}

/// Adds an entry, or replaces the one with the same key, and moves it to the
/// front. One entry per call, so two windows saving at once both land.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn history_upsert(
    app: AppHandle,
    window: tauri::WebviewWindow,
    kind: HistoryKind,
    entry: Value,
) -> Result<(), String> {
    let stores = live();
    if !kind.valid(&entry) {
        return Err(format!("invalid {kind:?} history entry"));
    }
    let entry = match kind {
        HistoryKind::Chat => stores.chat.save(entry),
        HistoryKind::Clipboard => {
            stores.clipboard.upsert(kind, entry.clone());
            entry
        }
    };
    emit_to_all(
        &app,
        "history-changed",
        HistoryChanged {
            kind,
            op: HistoryOp::Upsert { entry },
            from: window.label().to_string(),
        },
    );
    Ok(())
}

/// Every conversation and memory, for a settings file.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn ai_records_export(app: AppHandle) -> Result<ai_records::AiRecords, String> {
    let stores = live();
    let global = crate::ai::workspace::global_agent_dir(&app)?;
    Ok(ai_records::collect(&stores.chat, &global))
}

/// Adds a settings file's conversations and memories; every window's history
/// hears of each conversation saved.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn ai_records_import(
    app: AppHandle,
    records: ai_records::AiRecords,
) -> Result<ai_records::Imported, String> {
    let stores = live();
    let global = crate::ai::workspace::global_agent_dir(&app)?;
    let (imported, saved) = ai_records::merge(&stores.chat, &global, records);
    for entry in saved {
        emit_to_all(
            &app,
            "history-changed",
            HistoryChanged {
                kind: HistoryKind::Chat,
                op: HistoryOp::Upsert { entry },
                from: String::new(),
            },
        );
    }
    Ok(imported)
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn history_remove(
    app: AppHandle,
    window: tauri::WebviewWindow,
    kind: HistoryKind,
    key: String,
) {
    let stores = live();
    match kind {
        HistoryKind::Chat => stores.chat.remove(&key),
        HistoryKind::Clipboard => {
            stores.clipboard.remove(kind, &key);
        }
    }
    emit_to_all(
        &app,
        "history-changed",
        HistoryChanged {
            kind,
            op: HistoryOp::Remove { key },
            from: window.label().to_string(),
        },
    );
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn history_clear(app: AppHandle, window: tauri::WebviewWindow, kind: HistoryKind) {
    let stores = live();
    match kind {
        HistoryKind::Chat => stores.chat.clear(),
        HistoryKind::Clipboard => {
            stores.clipboard.clear();
        }
    }
    emit_to_all(
        &app,
        "history-changed",
        HistoryChanged {
            kind,
            op: HistoryOp::Clear,
            from: window.label().to_string(),
        },
    );
}

/// One saved conversation whole, turns included. `None` when its file is gone.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn chat_history_get(id: String) -> Option<Value> {
    let stores = live();
    stores.chat.get(&id)
}

/// The saved conversations with every word of `query` in a message or a
/// reply, newest first (the history list's search).
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn chat_history_search(query: String) -> Vec<Value> {
    let stores = live();
    stores.chat.search(&query, 50)
}

/// How many older conversations sit in the chat history's trash.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn chat_history_archived() -> usize {
    let stores = live();
    stores.chat.archived()
}

/// A document saved under a new path: its conversations follow it.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn chat_history_move_document(app: AppHandle, from: String, to: String) {
    let stores = live();
    move_conversations(&app, stores, &[(from, to)]);
}

/// The conversations of each `(from, to)` document follow it; every window's
/// history list is told once if any moved.
pub fn move_conversations(app: &AppHandle, stores: &Stores, pairs: &[(String, String)]) {
    let mut any = false;
    for (from, to) in pairs {
        any |= stores.chat.move_document(from, to);
    }
    if any {
        emit_to_all(
            app,
            "history-changed",
            HistoryChanged {
                kind: HistoryKind::Chat,
                op: HistoryOp::Reload,
                from: String::new(),
            },
        );
    }
}

#[cfg(test)]
mod tests;
