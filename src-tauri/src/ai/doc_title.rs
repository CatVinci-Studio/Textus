//! The window's calls into `ai::doc_title`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::ai::side_budget::{head, Side, SideBudget};
#[allow(unused_imports)]
pub(crate) use ::ai::doc_title::*;

/// A short title for a document from its first few thousand characters, or
/// None.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn suggest_doc_title(
    provider: String,
    model: Option<String>,
    excerpt: String,
) -> Result<Option<String>, String> {
    ::ai::doc_title::suggest_doc_title(provider, model, excerpt).await
}
