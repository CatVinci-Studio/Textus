//! The window's calls into `ai::catalog`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::ai::catalog::*;
#[allow(unused_imports)]
use serde::Serialize;

/// Whether the chat composer offers Deep thinking for this provider and
/// Agent model (None: the provider's agent default).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ai_can_think_deeper(provider: String, model: Option<String>) -> bool {
    ::ai::catalog::ai_can_think_deeper(provider, model)
}
