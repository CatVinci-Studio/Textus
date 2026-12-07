//! The window's calls into `files::conventions`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod plugin_readers;

pub(crate) use files::conventions::*;

/// A document's or folder's conventions, for the editor and for plugins.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn folder_conventions(path: String) -> Result<Conventions, String> {
    files::conventions::folder_conventions(path).await
}

/// A project's own settings file (`.textus/settings.json`) as a whole, read
/// as the conventions read it (comments and trailing commas allowed); {}
/// when it isn't there or is empty, null when it doesn't read as settings.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn project_settings_read(root: String) -> serde_json::Value {
    files::conventions::project_settings_read(root).await
}
