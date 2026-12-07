//! The window's calls into `ai::kept_proposals`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::ai::workspace::project_dir;
#[allow(unused_imports)]
pub(crate) use ::ai::kept_proposals::*;
#[allow(unused_imports)]
use std::path::{Component, Path, PathBuf};

/// The proposals kept for the document, or None when there are none - their
/// pictures waiting again, for the frontend to fetch by id.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn kept_proposals_read(
    doc_path: String,
    workspace_root: Option<String>,
) -> Option<serde_json::Value> {
    ::ai::kept_proposals::kept_proposals_read(doc_path, workspace_root).await
}

/// Keeps `kept` for the document, with the made pictures among `pictures`; with
/// None, removes what was kept.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn kept_proposals_write(
    doc_path: String,
    workspace_root: Option<String>,
    kept: Option<serde_json::Value>,
    pictures: Vec<String>,
) -> Result<(), String> {
    ::ai::kept_proposals::kept_proposals_write(doc_path, workspace_root, kept, pictures).await
}
