//! The window's calls into `ai::client`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod completion;
pub(crate) mod grammar;

#[allow(unused_imports)]
use crate::ai::catalog;
#[allow(unused_imports)]
use crate::ai::route::{self, OpenaiAuth};
#[allow(unused_imports)]
pub(crate) use ::ai::client::*;
#[allow(unused_imports)]
use aicompat::providers::{anthropic, custom, openai_api_key, openai_codex};
#[allow(unused_imports)]
pub(crate) use completion::*;
#[allow(unused_imports)]
pub(crate) use grammar::*;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};

/// Live model list for the agent model picker in Settings. A custom
/// endpoint has fetch_custom_models instead.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn fetch_agent_models(provider: String) -> Result<Vec<String>, String> {
    ::ai::client::fetch_agent_models(provider).await
}
