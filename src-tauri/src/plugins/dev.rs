//! The window's calls into `plugins::dev`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::install::{installed, read_checked_manifest, InstalledPlugin};
#[allow(unused_imports)]
use super::require_id;
#[allow(unused_imports)]
use super::state::{self, PluginEntry};
#[allow(unused_imports)]
pub(crate) use ::plugins::dev::*;
#[allow(unused_imports)]
use std::path::PathBuf;

/// Load a plugin folder…: the plugin runs from where it is, so changes show on
/// reload. It starts off, like any new plugin - over one already here as
/// well: other code under its id gets none of its permissions or secrets.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_load_dev(path: String) -> Result<InstalledPlugin, String> {
    ::plugins::dev::plugin_load_dev(path)
}

/// When a developer's plugin folder last changed (newest file, in ms, ignoring
/// node_modules and .git), so the window reloads it. None for other plugins.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_dev_stamp(id: String) -> Result<Option<f64>, String> {
    ::plugins::dev::plugin_dev_stamp(id)
}
