//! The window's calls into `plugins::ssh`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::{plugins_root, require_id};
#[allow(unused_imports)]
pub(crate) use ::plugins::ssh::*;
#[allow(unused_imports)]
use link::Link;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use std::collections::{BTreeMap, BTreeSet, HashMap};
#[allow(unused_imports)]
use std::path::Path;
#[allow(unused_imports)]
use std::sync::atomic::{AtomicU32, Ordering};
#[allow(unused_imports)]
use std::sync::{Arc, Mutex};
#[allow(unused_imports)]
use tauri::ipc::Response;

/// The hosts named in the user's `~/.ssh/config`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_ssh_hosts(id: String) -> Result<Vec<String>, String> {
    ::plugins::ssh::plugin_ssh_hosts(id)
}

/// The user's yes to `id` reaching `host`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_ssh_allow(id: String, host: String) -> Result<(), String> {
    ::plugins::ssh::plugin_ssh_allow(id, host)
}

/// A link to `host`; refused with NOT_ALLOWED until the user said yes.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_ssh_connect(id: String, host: String) -> Result<u32, String> {
    ::plugins::ssh::plugin_ssh_connect(id, host).await
}

/// The folder the link starts in: the user's home there.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_ssh_home(id: String, session: u32) -> Result<String, String> {
    ::plugins::ssh::plugin_ssh_home(id, session).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_ssh_list(
    id: String,
    session: u32,
    path: String,
) -> Result<Vec<RemoteEntry>, String> {
    ::plugins::ssh::plugin_ssh_list(id, session, path).await
}

/// A file's bytes, as a raw response (no generated binding: `call`).
#[tauri::command]
pub async fn plugin_ssh_read(
    id: String,
    session: u32,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    ::plugins::ssh::plugin_ssh_read(id, session, path)
        .await
        .map(tauri::ipc::Response::new)
}

/// Writes a file whole; base64 for bytes.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_ssh_write(
    id: String,
    session: u32,
    path: String,
    contents: String,
    base64: bool,
) -> Result<(), String> {
    ::plugins::ssh::plugin_ssh_write(id, session, path, contents, base64).await
}

/// A new empty file or folder; a name taken is refused.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_ssh_create(
    id: String,
    session: u32,
    path: String,
    folder: bool,
) -> Result<(), String> {
    ::plugins::ssh::plugin_ssh_create(id, session, path, folder).await
}

/// Moves or renames; a name taken is refused.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_ssh_rename(
    id: String,
    session: u32,
    from: String,
    to: String,
) -> Result<(), String> {
    ::plugins::ssh::plugin_ssh_rename(id, session, from, to).await
}

/// Deletes a file, or an empty folder, for good.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_ssh_remove(id: String, session: u32, path: String) -> Result<(), String> {
    ::plugins::ssh::plugin_ssh_remove(id, session, path).await
}

/// Closes one link, or (no session) every link of the plugin.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_ssh_close(id: String, session: Option<u32>) -> Result<(), String> {
    ::plugins::ssh::plugin_ssh_close(id, session).await
}
