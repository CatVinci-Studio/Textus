//! The window's calls into `plugins::scripts`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::{install::InstalledPlugin, require_id};
#[allow(unused_imports)]
pub(crate) use ::plugins::scripts::*;
#[allow(unused_imports)]
use serde_json::json;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};

/// Settings › Plugins › Open Scripts Folder: made if it isn't there.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_open_scripts_dir() -> Result<(), String> {
    ::plugins::scripts::plugin_open_scripts_dir()
}
