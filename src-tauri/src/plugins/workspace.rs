//! The window's calls into `files::workspace`: each hands over what it was given
//! and gives back the answer.

use super::access::checked_root;
pub(crate) use files::workspace::*;
use std::path::Path;
use std::time::Instant;

/// Every Markdown document in the folder, in the sidebar's order, with its text.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_documents(
    app: tauri::AppHandle,
    id: String,
    root: String,
) -> Result<WorkspaceDocuments, String> {
    checked_root(&app, &id, &root)?;
    tokio::task::spawn_blocking(move || documents_in(Path::new(&root)))
        .await
        .map_err(|e| e.to_string())
}
/// The folder's documents' lines holding `query`, ignoring case, in the
/// sidebar's order: at most `limit` (and MAX_SEARCH_HITS).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_search(
    app: tauri::AppHandle,
    id: String,
    root: String,
    query: String,
    limit: Option<u32>,
) -> Result<SearchResult, String> {
    checked_root(&app, &id, &root)?;
    let limit = limit.map_or(200, |n| n as usize).clamp(1, MAX_SEARCH_HITS);
    tokio::task::spawn_blocking(move || {
        search_in(
            Path::new(&root),
            &query,
            limit,
            Instant::now() + SEARCH_TIME,
        )
    })
    .await
    .map_err(|e| e.to_string())
}
