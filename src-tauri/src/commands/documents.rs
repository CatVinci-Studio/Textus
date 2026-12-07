//! Rename and delete for the iPhone's document list, inside the app's own
//! Documents folder; iOS only. The work is `files::own_documents`.

use std::path::PathBuf;
use tauri::Manager;

fn documents(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path().document_dir().map_err(|e| e.to_string())
}

/// Renames in place (same folder). Returns the new path.
#[tauri::command]
pub async fn rename_entry(
    app: tauri::AppHandle,
    path: String,
    name: String,
) -> Result<String, String> {
    files::own_documents::rename(&documents(&app)?, path, name).await
}

/// Deletes a document. There is no Trash in an app's sandbox, so the
/// frontend confirms first. Files only: the list never shows a folder.
#[tauri::command]
pub async fn delete_entry(app: tauri::AppHandle, path: String) -> Result<(), String> {
    files::own_documents::delete(&documents(&app)?, path).await
}
