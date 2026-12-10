//! Settings, UI state and the two histories as plain JSON files owned by Rust:
//! hand-repairable, and patched per field so windows can't undo each other.
//! Held in memory, broadcast, written back debounced; webviews get a boot snapshot.

use serde_json::{json, Map, Value};
#[cfg_attr(mobile, allow(unused_imports))]
use std::path::Path;
#[cfg_attr(mobile, allow(unused_imports))]
use std::sync::Arc;
#[cfg_attr(mobile, allow(unused_imports))]
use std::time::Duration;
use tauri::{AppHandle, Manager};

pub(crate) use files::settings::*;

mod app;
#[cfg(desktop)]
pub mod outside;
pub(crate) use app::*;
mod window_background;
use ::ai::records as ai_records;
pub(crate) use window_background::*;

/// The live settings, for a window to correct its boot snapshot with.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn settings_get() -> Snapshot {
    settings_snapshot()
}

/// Changes the given top-level settings fields and tells every window
/// ("settings-changed").
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn settings_patch(
    app: AppHandle,
    window: tauri::WebviewWindow,
    patch: Map<String, Value>,
) -> u64 {
    patched(&app, patch, window.label())
}

/// A window's patch taken: MCP servers' secrets go to the key store before
/// any window hears them, then what follows outside the windows.
fn patched(
    app: &AppHandle,
    #[cfg_attr(mobile, allow(unused_mut))] mut patch: Map<String, Value>,
    from: &str,
) -> u64 {
    #[cfg(desktop)]
    if let Some(servers) = patch.get_mut(crate::mcp::SERVERS_KEY) {
        crate::mcp::secrets::seal(servers);
    }
    let keys = patch.clone();
    let (stores, rev) = patch_from_window(patch, from);
    settings_took(app, stores, &keys);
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
    window: tauri::WebviewWindow,
    defaults: Map<String, Value>,
) -> Snapshot {
    fill_defaults(&defaults, window.label())
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ui_state_get() -> Value {
    ui_state()
}

/// Same top-level merge as settings. Not broadcast: remembered for the next
/// window or launch only. An imported theme's chrome lands after the
/// settings that picked it: the windows' backgrounds follow it then.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ui_state_patch(app: AppHandle, patch: Map<String, Value>) {
    live().ui_state.patch(&patch);
    if patch.contains_key("themeChrome") {
        theme_changed(&app);
    }
}

/// The clipboard entries, or the chat history's index: each conversation's
/// summary without its turns (`chat_history_get` has those).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn history_list(kind: HistoryKind) -> Value {
    files::settings::history_list(kind)
}

/// Adds an entry, or replaces the one with the same key, and moves it to the
/// front. One entry per call, so two windows saving at once both land.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn history_upsert(
    window: tauri::WebviewWindow,
    kind: HistoryKind,
    entry: Value,
) -> Result<(), String> {
    files::settings::history_upsert(kind, entry, window.label())
}

/// Every conversation and memory, for a settings file.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn ai_records_export() -> Result<ai_records::AiRecords, String> {
    ai_records::export()
}

/// Adds a settings file's conversations and memories; every window's history
/// hears of each conversation saved.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn ai_records_import(records: ai_records::AiRecords) -> Result<ai_records::Imported, String> {
    ai_records::import(records)
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn history_remove(window: tauri::WebviewWindow, kind: HistoryKind, key: String) {
    files::settings::history_remove(kind, key, window.label())
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn history_clear(window: tauri::WebviewWindow, kind: HistoryKind) {
    files::settings::history_clear(kind, window.label())
}

/// One saved conversation whole, turns included. `None` when its file is gone.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn chat_history_get(id: String) -> Option<Value> {
    chat_get(&id)
}

/// The saved conversations with every word of `query` in a message or a
/// reply, newest first (the history list's search).
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn chat_history_search(query: String) -> Vec<Value> {
    chat_search(&query)
}

/// How many older conversations sit in the chat history's trash.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn chat_history_archived() -> usize {
    files::settings::chat_archived()
}

/// A document saved under a new path: its conversations follow it.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn chat_history_move_document(from: String, to: String) {
    chat_move_document(from, to)
}

#[cfg(test)]
mod tests;
