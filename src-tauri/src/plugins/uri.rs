//! The window's calls into `plugins::uri`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::plugins::uri::*;
#[allow(unused_imports)]
use std::sync::Mutex;

/// Hands the waiting links to the window that asks, and forgets them.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_take_uris() -> Vec<String> {
    ::plugins::uri::plugin_take_uris()
}
