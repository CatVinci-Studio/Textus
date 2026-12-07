//! The window's calls into `files::link_root`: each hands over what it was given
//! and gives back the answer.

/// `link_root` for the window: where `/img/a.png` and `[a](/docs/a.md)` are
/// read from.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn document_link_root(
    doc_path: String,
    folder: Option<String>,
) -> Result<Option<String>, String> {
    files::link_root::document_link_root(doc_path, folder).await
}
