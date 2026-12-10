//! The window's calls into `files::undo_files`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use files::undo_files::*;

/// Keeps `history` for the document at `path` whose text hashes to `hash`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn undo_file_save(path: String, hash: String, history: String) -> Result<(), String> {
    files::undo_files::undo_file_save(path, hash, history).await
}

/// The history kept for `path`, if it ends at the text hashing to `hash`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn undo_file_load(path: String, hash: String) -> Result<Option<String>, String> {
    files::undo_files::undo_file_load(path, hash).await
}
