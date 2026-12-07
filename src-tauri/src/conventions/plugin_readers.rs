//! The window's calls into `files::conventions::plugin_readers`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::conventions::plugin_readers::*;

/// Marker files above `path` a plugin should read.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn conventions_pending(path: String) -> Vec<PendingRead> {
    files::conventions::plugin_readers::conventions_pending(path).await
}

/// A plugin's answer for the marker it was handed.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn conventions_answer(app: String, root: String, text: String, found: Option<Found>) {
    files::conventions::plugin_readers::conventions_answer(app, root, text, found)
}

/// The plugins' convention readers in this window.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn conventions_readers(window: tauri::Window, readers: Vec<PluginReader>) {
    set_readers(window.label(), readers);
}
