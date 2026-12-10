//! The window's calls into `ai::doc_data`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::commands::own_notes::{adopt_old_notes, kept_file_in, part_file_in, OwnPart};
#[allow(unused_imports)]
use crate::commands::undo_files;
#[allow(unused_imports)]
pub(crate) use ::ai::doc_data::*;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};

/// What is kept for `from` follows it to `to` (both already moved on disk).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn document_data_move(
    from: String,
    to: String,
    folder: Option<String>,
) -> Result<(), String> {
    ::ai::doc_data::document_data_move(from, to, folder).await
}
