//! The window's calls into `plugins::state`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::{plugins_root, require_id};
#[allow(unused_imports)]
pub(crate) use ::plugins::state::*;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use std::collections::BTreeMap;
#[allow(unused_imports)]
use std::sync::Mutex;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugins_state() -> PluginsState {
    ::plugins::state::plugins_state()
}

/// Settings › Plugins › Plugins, the switch for all of them.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugins_set_all(on: bool) -> Result<(), String> {
    ::plugins::state::plugins_set_all(on)
}

/// Turns a plugin on or off with the permissions the user granted it. A
/// developer-mode folder is kept.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_set(id: String, enabled: bool, granted: Vec<String>) -> Result<(), String> {
    ::plugins::state::plugin_set(id, enabled, granted)
}
