//! The window's calls into `plugins::install`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::manifest::types::PluginManifest;
#[allow(unused_imports)]
use super::{approval, state};
#[allow(unused_imports)]
use super::{data_dir, plugins_root, require_id, MANIFEST};
#[allow(unused_imports)]
pub(crate) use ::plugins::install::*;

/// Every installed plugin: `plugins/` and the developer folders in
/// `state.json`. Unreadable manifests are left out; a developer folder wins.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugins_installed() -> Result<Vec<InstalledPlugin>, String> {
    ::plugins::install::plugins_installed()
}

/// Copies a plugin folder or unpacks a `.textusplugin` into `plugins/<id>/`,
/// replacing an earlier version. Its switch and grants are left as they were.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_install(path: String) -> Result<InstalledPlugin, String> {
    ::plugins::install::plugin_install(path).await
}

/// Writes `files` into a folder of their own, then installs it as a package
/// is installed, replacing an earlier draft of the same plugin.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_install_files(files: Vec<PluginFile>) -> Result<InstalledPlugin, String> {
    ::plugins::install::plugin_install_files(files).await
}

/// Removes a plugin: its entry, its storage and, unless loaded from a
/// developer's folder, its files.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_uninstall(id: String) -> Result<(), String> {
    ::plugins::install::plugin_uninstall(id)
}

/// The picker for Install from file… (`.textusplugin`s or zips, several at
/// once) or, with `folder`, Load a plugin folder….
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_pick_package(
    window: tauri::WebviewWindow,
    folder: bool,
    filter_name: String,
) -> Option<Vec<String>> {
    use crate::dialogs::window_file_dialog;
    ::files::runtime::spawn_blocking(move || {
        let dialog = window_file_dialog(&window);
        if folder {
            dialog.blocking_pick_folder().map(|p| vec![p.to_string()])
        } else {
            dialog
                .add_filter(&filter_name, &["textusplugin", "zip"])
                .blocking_pick_files()
                .map(|ps| ps.iter().map(|p| p.to_string()).collect())
        }
    })
    .await
    .ok()
    .flatten()
}
