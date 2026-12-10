//! The window's calls into `ai::steer`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::ai::steer::*;
#[allow(unused_imports)]
use std::collections::HashMap;
#[allow(unused_imports)]
use std::sync::Mutex;

/// Puts `message` into the running request's inbox. False when no request of
/// that id is running: the caller sends it as a message of its own.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ai_steer(request_id: String, message: String) -> bool {
    ::ai::steer::ai_steer(request_id, message)
}
