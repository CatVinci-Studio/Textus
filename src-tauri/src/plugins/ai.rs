//! The window's calls into `plugins::ai`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::{plugins_root, require_id};
#[allow(unused_imports)]
pub(crate) use ::plugins::ai::*;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use std::collections::BTreeMap;
#[allow(unused_imports)]
use std::sync::Mutex;

/// Whether Textus AI is on, and the plugin's yes and tokens this month.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_ai_status(plugin: String) -> Result<PluginAiStatus, String> {
    ::plugins::ai::plugin_ai_status(plugin)
}

/// The user's yes to a plugin's first call; `more` also allows another
/// month's allowance, for this month.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_ai_allow(plugin: String, more: bool) -> Result<(), String> {
    ::plugins::ai::plugin_ai_allow(plugin, more)
}

/// The writing model's answer to `prompt`, for a plugin with `ai.model`
/// that the user allowed and that has tokens left this month. Cancelled
/// by `cancel_id` (plugin_http_cancel), only the question is counted.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_ai_complete(
    plugin: String,
    system: String,
    prompt: String,
    cancel_id: Option<String>,
) -> Result<String, String> {
    ::plugins::ai::plugin_ai_complete(plugin, system, prompt, cancel_id).await
}

/// [`plugin_ai_complete`], the answer streamed to `on_text` as it comes;
/// the whole returned. Cancelled, what was written so far is counted.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_ai_stream(
    plugin: String,
    system: String,
    prompt: String,
    on_text: tauri::ipc::Channel<String>,
    cancel_id: Option<String>,
) -> Result<String, String> {
    ::plugins::ai::plugin_ai_stream(
        plugin,
        system,
        prompt,
        ::ai::sink::Sink::new(move |event| on_text.send(event).is_ok()),
        cancel_id,
    )
    .await
}
