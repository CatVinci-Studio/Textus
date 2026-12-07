//! The window's calls into `ai::mcp`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::ai::tools::{Access, Run, Tool, EVERY_MODE};
#[allow(unused_imports)]
pub(crate) use ::ai::mcp::*;
#[allow(unused_imports)]
use aicompat::agent::{ToolCall, ToolOutput, ToolSpec};
#[allow(unused_imports)]
pub(crate) use client::{Connection, Endpoint, McpTool};
#[allow(unused_imports)]
pub(crate) use files::programs as path;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use serde_json::{json, Value};
#[allow(unused_imports)]
use std::collections::HashMap;
#[allow(unused_imports)]
use std::sync::Arc;
#[allow(unused_imports)]
use std::time::Duration;
#[allow(unused_imports)]
use tokio::sync::watch;

/// The servers that are on, each starting, ready or failed.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn mcp_status() -> Vec<ServerStatus> {
    ::ai::mcp::mcp_status().await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn mcp_restart(id: String) -> Vec<ServerStatus> {
    ::ai::mcp::mcp_restart(id).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn mcp_try(server: Value) -> Result<Tried, String> {
    ::ai::mcp::mcp_try(server).await
}
