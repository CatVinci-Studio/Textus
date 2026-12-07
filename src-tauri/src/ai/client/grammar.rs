//! The window's calls into `ai::client::grammar`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::*;
#[allow(unused_imports)]
pub(crate) use ::ai::client::grammar::*;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn ai_grammar_check(request: GrammarRequest) -> Result<Vec<GrammarIssue>, String> {
    ::ai::client::grammar::ai_grammar_check(request).await
}
