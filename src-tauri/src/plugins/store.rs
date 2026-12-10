//! The window's calls into `plugins::store`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::access::inside;
#[allow(unused_imports)]
use super::require_id;
#[allow(unused_imports)]
use super::state;
#[allow(unused_imports)]
pub(crate) use ::plugins::store::*;
#[allow(unused_imports)]
use serde::Deserialize;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};

/// What the plugin kept under `key`, or null.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_store_get(
    id: String,
    scope: StoreScope,
    root: Option<String>,
    key: String,
) -> Result<Option<serde_json::Value>, String> {
    ::plugins::store::plugin_store_get(id, scope, root, key)
}

/// Keeps `value` under `key`; null takes the key away.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_store_set(
    id: String,
    scope: StoreScope,
    root: Option<String>,
    key: String,
    value: serde_json::Value,
) -> Result<(), String> {
    ::plugins::store::plugin_store_set(id, scope, root, key, value)
}

/// Every key the plugin keeps there, in order.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_store_keys(
    id: String,
    scope: StoreScope,
    root: Option<String>,
) -> Result<Vec<String>, String> {
    ::plugins::store::plugin_store_keys(id, scope, root)
}

/// One of the plugin's own files there, as text.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_store_read(
    id: String,
    scope: StoreScope,
    root: Option<String>,
    path: String,
) -> Result<String, String> {
    ::plugins::store::plugin_store_read(id, scope, root, path)
}

/// Writes one of the plugin's own files there.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_store_write(
    id: String,
    scope: StoreScope,
    root: Option<String>,
    path: String,
    text: String,
) -> Result<(), String> {
    ::plugins::store::plugin_store_write(id, scope, root, path, text)
}

/// The plugin's own files there, as paths under its `files/`.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_store_files(
    id: String,
    scope: StoreScope,
    root: Option<String>,
) -> Result<Vec<String>, String> {
    ::plugins::store::plugin_store_files(id, scope, root)
}

/// Deletes one of the plugin's own files there.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_store_delete(
    id: String,
    scope: StoreScope,
    root: Option<String>,
    path: String,
) -> Result<(), String> {
    ::plugins::store::plugin_store_delete(id, scope, root, path)
}

/// How much a plugin keeps in each place, for Settings. `root` is the open
/// folder, for the project's.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_store_usage(id: String, root: Option<String>) -> Result<(u64, u64), String> {
    ::plugins::store::plugin_store_usage(id, root)
}

/// Empties one of a plugin's places (Clear data). Asked by the user, not the
/// plugin, which may be off.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_store_clear(
    id: String,
    scope: StoreScope,
    root: Option<String>,
) -> Result<(), String> {
    ::plugins::store::plugin_store_clear(id, scope, root)
}
