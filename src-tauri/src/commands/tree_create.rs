//! The window's calls into `files::tree_create`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::tree_create::*;

/// Creates an empty Markdown document in `dir`, and the folders on the way
/// a name with slashes gives.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn tree_create_document(dir: String, name: String) -> Result<Created, String> {
    files::tree_create::tree_create_document(dir, name).await
}

/// Creates a folder in `dir`, and the folders on the way a name with
/// slashes gives.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn tree_create_folder(dir: String, name: String) -> Result<Created, String> {
    files::tree_create::tree_create_folder(dir, name).await
}
