//! The window's calls into `plugins::workspace`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::access::checked_root;
#[allow(unused_imports)]
pub(crate) use ::plugins::workspace::*;
#[allow(unused_imports)]
use std::path::Path;
#[allow(unused_imports)]
use std::time::Instant;

/// Every Markdown document in the folder, in the sidebar's order, with its text.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_documents(id: String, root: String) -> Result<WorkspaceDocuments, String> {
    ::plugins::workspace::plugin_fs_documents(id, root).await
}

/// The folder's documents' lines holding `query`, ignoring case, in the
/// sidebar's order: at most `limit` (and MAX_SEARCH_HITS).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_search(
    id: String,
    root: String,
    query: String,
    limit: Option<u32>,
) -> Result<SearchResult, String> {
    ::plugins::workspace::plugin_fs_search(id, root, query, limit).await
}
