//! The window's calls into `ai::own_notes`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::ai::own_notes::*;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};

/// Brings the notes of the documents under `folder`, just opened, into it.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn own_notes_adopt(folder: String) -> Result<(), String> {
    ::ai::own_notes::own_notes_adopt(folder).await
}

/// What is kept of `part` for the document at `path`, as the JSON it was
/// written as - none when nothing is.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn own_notes_read(
    path: String,
    part: OwnPart,
    folder: Option<String>,
) -> Result<Option<String>, String> {
    ::ai::own_notes::own_notes_read(path, part, folder).await
}

/// Keeps `value` (JSON: a list of notes, or the revisions' object) as
/// `part` for the document at `path`; an empty one removes its file.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn own_notes_write(
    path: String,
    part: OwnPart,
    value: String,
    folder: Option<String>,
) -> Result<(), String> {
    ::ai::own_notes::own_notes_write(path, part, value, folder).await
}
