//! The window's calls into `plugins::export`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::{access::plugin_home, require_id, state};
#[allow(unused_imports)]
pub(crate) use ::plugins::export::*;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};

/// Export for publishing: plugin `id` laid out in `folder` as `publisher`'s.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_export(id: String, publisher: String, folder: String) -> Result<String, String> {
    ::plugins::export::plugin_export(id, publisher, folder)
}
