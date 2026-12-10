//! Settings, UI state and the two histories as plain JSON files:
//! hand-repairable, and patched per field so windows can't undo each other.
//! Held in memory, written back debounced.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

pub mod chat_history;
pub use chat_history::ChatHistory;
mod store;
pub use store::*;
mod stores;
pub use stores::*;

static LIVE: OnceLock<Stores> = OnceLock::new();

/// Loads every store, once, before any window is built (their boot scripts
/// are made from it); a second call changes nothing.
pub fn load(config_dir: &Path, data_dir: &Path) -> &'static Stores {
    LIVE.get_or_init(|| Stores::load(config_dir, data_dir))
}

/// The stores, once loaded.
pub fn stores() -> Option<&'static Stores> {
    LIVE.get()
}

/// A settings field as Rust sees it, for the few decisions Rust makes itself
/// (some before any webview exists).
pub fn read_setting(key: &str) -> Option<Value> {
    let (settings, _) = stores()?.settings.snapshot();
    settings.get(key).cloned()
}

/// An on/off setting Rust reads, or its default from
/// src/platform/prefs/backend-defaults.json, which the frontend's defaults take too.
pub fn read_flag(key: &str) -> bool {
    flag(read_setting(key), key)
}

/// `stored` as on/off, or `key`'s default when unset (a build from before it).
pub fn flag(stored: Option<Value>, key: &str) -> bool {
    stored
        .and_then(|v| v.as_bool())
        .unwrap_or_else(|| flag_default(key))
}

pub fn flag_default(key: &str) -> bool {
    static DEFAULTS: std::sync::LazyLock<Map<String, Value>> = std::sync::LazyLock::new(|| {
        serde_json::from_str(include_str!(
            "../../../../src/platform/prefs/backend-defaults.json"
        ))
        .expect("backend-defaults.json")
    });
    DEFAULTS
        .get(key)
        .and_then(Value::as_bool)
        .expect("a flag Rust reads is in backend-defaults.json")
}

/// The stores: loaded before anything that asks for them runs.
pub fn live() -> &'static Stores {
    stores().expect("the settings are loaded before any window")
}

/// A change to the settings, as every window hears it ("settings-changed").
#[derive(Serialize, Clone)]
pub struct SettingsChanged {
    pub rev: u64,
    pub patch: Map<String, Value>,
    /// The window that made it; empty when none did, so every one applies it.
    pub from: String,
}

/// Changes settings fields on Rust's own initiative and tells every window,
/// as a window's own patch does.
pub fn patch_from_backend(patch: Map<String, Value>) -> Option<u64> {
    let stores = stores()?;
    let rev = stores.patch_settings(&patch);
    crate::host::emit_windows(
        "settings-changed",
        SettingsChanged {
            rev,
            patch,
            from: String::new(),
        },
    );
    Some(rev)
}

/// A change to a history list, as every window hears it ("history-changed").
#[derive(Serialize, Clone)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum HistoryOp {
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
pub struct HistoryChanged {
    pub kind: HistoryKind,
    pub op: HistoryOp,
    pub from: String,
}

/// The conversations of each `(from, to)` document follow it; every window's
/// history list is told once if any moved.
pub fn move_conversations(stores: &Stores, pairs: &[(String, String)]) {
    let mut any = false;
    for (from, to) in pairs {
        any |= stores.chat.move_document(from, to);
    }
    if any {
        crate::host::emit_windows(
            "history-changed",
            HistoryChanged {
                kind: HistoryKind::Chat,
                op: HistoryOp::Reload,
                from: String::new(),
            },
        );
    }
}

/// A store's value and the revision it stands at, as a window takes it.
#[derive(Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct Snapshot {
    value: Value,
    rev: u64,
}

/// The live settings, for a window to correct its boot snapshot with.
pub fn settings_snapshot() -> Snapshot {
    let (value, rev) = live().settings.snapshot();
    Snapshot { value, rev }
}

/// A window's change to the settings, told to every window
/// ("settings-changed"); the stores and the new revision.
pub fn patch_from_window(patch: Map<String, Value>, from: &str) -> (&'static Stores, u64) {
    let stores = live();
    let rev = stores.patch_settings(&patch);
    crate::host::emit_windows(
        "settings-changed",
        SettingsChanged {
            rev,
            patch,
            from: from.to_string(),
        },
    );
    (stores, rev)
}

/// Writes out the frontend's defaults for missing settings fields, never over a
/// set one, and answers with the live settings for the window `from` to adopt.
pub fn fill_defaults(defaults: &Map<String, Value>, from: &str) -> Snapshot {
    if let Some((patch, rev)) = live().fill_missing_settings(defaults) {
        crate::host::emit_windows(
            "settings-changed",
            SettingsChanged {
                rev,
                patch,
                from: from.to_string(),
            },
        );
    }
    settings_snapshot()
}

/// What the windows remember between launches (sizes, open panels).
pub fn ui_state() -> Value {
    live().ui_state.snapshot().0
}

/// The clipboard entries, or the chat history's index: each conversation's
/// summary without its turns (`chat_get` has those).
pub fn history_list(kind: HistoryKind) -> Value {
    let stores = live();
    match kind {
        HistoryKind::Chat => stores.chat.list(),
        HistoryKind::Clipboard => stores.clipboard.snapshot().0,
    }
}

fn history_changed(kind: HistoryKind, op: HistoryOp, from: &str) {
    crate::host::emit_windows(
        "history-changed",
        HistoryChanged {
            kind,
            op,
            from: from.to_string(),
        },
    );
}

/// Adds an entry, or replaces the one with the same key, and moves it to the
/// front. One entry per call, so two windows saving at once both land.
pub fn history_upsert(kind: HistoryKind, entry: Value, from: &str) -> Result<(), String> {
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
    history_changed(kind, HistoryOp::Upsert { entry }, from);
    Ok(())
}

pub fn history_remove(kind: HistoryKind, key: String, from: &str) {
    let stores = live();
    match kind {
        HistoryKind::Chat => stores.chat.remove(&key),
        HistoryKind::Clipboard => {
            stores.clipboard.remove(kind, &key);
        }
    }
    history_changed(kind, HistoryOp::Remove { key }, from);
}

pub fn history_clear(kind: HistoryKind, from: &str) {
    let stores = live();
    match kind {
        HistoryKind::Chat => stores.chat.clear(),
        HistoryKind::Clipboard => {
            stores.clipboard.clear();
        }
    }
    history_changed(kind, HistoryOp::Clear, from);
}

/// One saved conversation whole, turns included. `None` when its file is gone.
pub fn chat_get(id: &str) -> Option<Value> {
    live().chat.get(id)
}

/// The saved conversations with every word of `query` in a message or a
/// reply, newest first (the history list's search).
pub fn chat_search(query: &str) -> Vec<Value> {
    live().chat.search(query, 50)
}

/// How many older conversations sit in the chat history's trash.
pub fn chat_archived() -> usize {
    live().chat.archived()
}

/// A document saved under a new path: its conversations follow it.
pub fn chat_move_document(from: String, to: String) {
    move_conversations(live(), &[(from, to)]);
}

#[cfg(test)]
mod tests;
