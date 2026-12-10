//! The window's calls into `plugins::metadata::texts`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::{blocks_of, parse_document, DocumentMeta};
#[allow(unused_imports)]
pub(crate) use ::plugins::metadata::texts::*;
#[allow(unused_imports)]
use serde::Deserialize;

/// Reads no file: the window hands the texts in.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_metadata_of_texts(documents: Vec<DocumentText>, blocks: bool) -> Vec<DocumentMeta> {
    ::plugins::metadata::texts::plugin_metadata_of_texts(documents, blocks)
}
