//! The window's calls into `ai::cancel`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::ai::cancel::*;
#[allow(unused_imports)]
use std::collections::HashMap;
#[allow(unused_imports)]
use std::future::Future;
#[allow(unused_imports)]
use std::sync::Mutex;
#[allow(unused_imports)]
use tokio::sync::oneshot;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ai_cancel(request_id: String) {
    ::ai::cancel::ai_cancel(request_id)
}
