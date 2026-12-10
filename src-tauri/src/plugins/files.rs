//! The window's calls into `plugins::files`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::access::{granted_path, FsEntry};
#[allow(unused_imports)]
use super::{require_id, state};
#[allow(unused_imports)]
pub(crate) use ::plugins::files::*;
#[allow(unused_imports)]
use serde::Serialize;
#[allow(unused_imports)]
use std::collections::BTreeMap;

/// The file at `path`, or None when nothing is there.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_stat(
    id: String,
    root: String,
    path: String,
) -> Result<Option<FsEntry>, String> {
    ::plugins::files::plugin_fs_stat(id, root, path).await
}

/// A new file holding `text`, and the folders it is in; refused when
/// something is there already.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_create(
    id: String,
    root: String,
    path: String,
    text: String,
) -> Result<(), String> {
    ::plugins::files::plugin_fs_create(id, root, path, text).await
}

/// A text file and its version; "" and the absent token when it isn't
/// there yet.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_read_versioned(
    id: String,
    root: String,
    path: String,
) -> Result<VersionedText, String> {
    ::plugins::files::plugin_fs_read_versioned(id, root, path).await
}

/// Writes `text` only if the file is still the version `token` names:
/// false, and nothing written, when it changed since it was read. The
/// app's own guarded write (`disk::documents::write_now`): compared right
/// before the rename.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_write_if(
    id: String,
    root: String,
    path: String,
    text: String,
    token: String,
) -> Result<bool, String> {
    ::plugins::files::plugin_fs_write_if(id, root, path, text, token).await
}

/// One of the plugin's own secrets; it needs no permission, and reaches no
/// other plugin's.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_secret_get(id: String, key: String) -> Result<Option<String>, String> {
    ::plugins::files::plugin_secret_get(id, key)
}

/// Keeps a secret of the plugin's; `None` forgets it.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_secret_set(id: String, key: String, value: Option<String>) -> Result<(), String> {
    ::plugins::files::plugin_secret_set(id, key, value)
}

/// An Obsidian vault's own settings file, `<vault>/.obsidian/<name>`, as
/// text; None when it isn't there. The one hidden folder plugins may read
/// from, and only a file at its top: a plugin's saved data lives deeper
/// (plugins/<id>/data.json) and holds its tokens.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_app_settings(
    id: String,
    vault: String,
    name: String,
) -> Result<Option<String>, String> {
    ::plugins::files::plugin_app_settings(id, vault, name).await
}
