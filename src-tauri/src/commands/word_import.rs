//! The window's calls into `files::word_import`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::word_import::*;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_word_document(path: String) -> Result<WordDocument, String> {
    files::word_import::open_word_document(path).await
}
