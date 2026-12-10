//! The window's calls into `plugins::ai_tools`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::ai::tools::{Access, Run, Tool, EVERY_MODE};
#[allow(unused_imports)]
pub(crate) use ::plugins::ai_tools::*;
#[allow(unused_imports)]
use aicompat::agent::{ToolCall, ToolOutput, ToolSpec};
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use serde_json::{json, Value};
#[allow(unused_imports)]
use std::collections::HashMap;
#[allow(unused_imports)]
use std::sync::Mutex;
#[allow(unused_imports)]
use std::time::Duration;
#[allow(unused_imports)]
use tokio::sync::oneshot;

/// The tools a window's plugins offer now; none when it closes or its
/// plugins are off.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_ai_tools_set(window: tauri::Window, tools: Vec<PluginAiTool>) {
    ::plugins::ai_tools::plugin_ai_tools_set(window.label().to_string(), tools)
}

/// What a plugin's tool answered (`text`), or why it couldn't (`error`).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_ai_tool_result(call_id: String, text: Option<String>, error: Option<String>) {
    ::plugins::ai_tools::plugin_ai_tool_result(call_id, text, error)
}
