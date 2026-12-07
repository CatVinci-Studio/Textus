//! The window's calls into `plugins::access`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::state::{self, PluginsState};
#[allow(unused_imports)]
use super::{plugins_root, require_id};
#[allow(unused_imports)]
pub(crate) use ::plugins::access::*;
#[allow(unused_imports)]
use serde::Serialize;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};
#[allow(unused_imports)]
use tauri::ipc::Response;

/// One of the plugin's own files. Read even while it is off, so Settings can
/// show its icon.
#[tauri::command]
pub async fn plugin_file(id: String, rel: String) -> Result<tauri::ipc::Response, String> {
    ::plugins::access::plugin_file(id, rel)
        .await
        .map(tauri::ipc::Response::new)
}

/// The file a custom editor was opened on, which the user chose to open.
#[tauri::command]
pub async fn plugin_read_resource(
    id: String,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    ::plugins::access::plugin_read_resource(id, path)
        .await
        .map(tauri::ipc::Response::new)
}

#[tauri::command]
pub async fn plugin_fs_read(
    id: String,
    root: String,
    path: String,
) -> Result<tauri::ipc::Response, String> {
    ::plugins::access::plugin_fs_read(id, root, path)
        .await
        .map(tauri::ipc::Response::new)
}

/// A folder's entries, hidden ones left out.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_list(
    id: String,
    root: String,
    path: String,
) -> Result<Vec<FsEntry>, String> {
    ::plugins::access::plugin_fs_list(id, root, path).await
}

/// Writes a file in the folder, making the folders it is in. `contents` is
/// text, or base64 with `base64`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_write(
    id: String,
    root: String,
    path: String,
    contents: String,
    base64: Option<bool>,
) -> Result<(), String> {
    ::plugins::access::plugin_fs_write(id, root, path, contents, base64).await
}

/// Renames or moves a file or folder within the folder. Refuses to put it
/// over something that is there.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_rename(
    id: String,
    root: String,
    from: String,
    to: String,
) -> Result<(), String> {
    ::plugins::access::plugin_fs_rename(id, root, from, to).await
}

/// Moves a file or folder in the folder to the system Trash - never a
/// delete the user can't undo. Refused with `noTrash` where there is none.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_trash(id: String, root: String, path: String) -> Result<(), String> {
    ::plugins::access::plugin_fs_trash(id, root, path).await
}

/// The checks of [`plugin_fs_trash`] alone, and the file they allow: iOS
/// moves it to Recently Deleted through the native plugin, as the sidebar does.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_trash_path(
    id: String,
    root: String,
    path: String,
) -> Result<String, String> {
    ::plugins::access::plugin_fs_trash_path(id, root, path).await
}

/// Makes a folder (and the folders it is in) in the folder.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_mkdir(id: String, root: String, path: String) -> Result<(), String> {
    ::plugins::access::plugin_fs_mkdir(id, root, path).await
}
