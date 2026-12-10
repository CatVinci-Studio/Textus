//! The window's calls into `ai::next_message`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::ai::memory::Exchange;
#[allow(unused_imports)]
use crate::ai::side_budget::{Side, SideBudget};
#[allow(unused_imports)]
pub(crate) use ::ai::next_message::*;

/// The messages the writer will probably send next, most likely first;
/// empty when there is no clear next step.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn suggest_next_message(
    provider: String,
    model: Option<String>,
    exchange: Exchange,
) -> Result<Vec<String>, String> {
    ::ai::next_message::suggest_next_message(provider, model, exchange).await
}
