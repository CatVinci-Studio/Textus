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

#[cfg(test)]
mod tests;
