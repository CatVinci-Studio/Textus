//! The window's calls into `files::folder`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::folder::*;
#[cfg_attr(mobile, allow(unused_imports))]
use std::path::Path;

/// The files under `root`, for the sidebar's file-name search. Refuses the home
/// folder and a drive root ("tooBroad"): a walk there is everything the user owns.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn index_folder(root: String) -> Result<FolderIndex, String> {
    files::folder::index_folder(root).await
}

/// Every Markdown document under `root` with its text, for the links a rename
/// in the sidebar updates. Refuses what `index_folder` refuses.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn folder_documents(
    root: String,
) -> Result<crate::plugins::workspace::WorkspaceDocuments, String> {
    files::folder::folder_documents(root).await
}

/// The lines of the documents under `root` holding `query`, ignoring case,
/// for the Search page. Refuses what `index_folder` refuses.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn search_folder_text(
    window: tauri::WebviewWindow,
    root: String,
    query: String,
) -> Result<crate::plugins::workspace::SearchResult, String> {
    files::folder::search_folder_text(window.label(), root, query).await
}
/// File > Open Folder…: a folder picker. The home folder or a drive root is
/// refused as tooBroad for the frontend to explain.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn pick_open_folder(window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        crate::dialogs::window_file_dialog(&window).blocking_pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?
    .map(|p| p.to_string());
    if picked
        .as_deref()
        .is_some_and(|p| files::walk::is_too_broad(Path::new(p)))
    {
        return Err(crate::errors::error("tooBroad"));
    }
    Ok(picked)
}
