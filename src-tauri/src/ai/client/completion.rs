//! The window's calls into `ai::client::completion`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::*;
#[allow(unused_imports)]
use crate::ai::side_budget::{head, tail, Side, SideBudget};
#[allow(unused_imports)]
pub(crate) use ::ai::client::completion::*;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn ai_complete(request: CompletionRequest) -> Result<String, String> {
    ::ai::client::completion::ai_complete(request).await
}
