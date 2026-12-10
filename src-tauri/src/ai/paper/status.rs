//! The window's calls into `ai::paper::status`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::GenreForm;
#[allow(unused_imports)]
use super::{
    clear_sections, load, load_section, outline, paper_root, save, Outline, Paper, PaperStage,
};
#[allow(unused_imports)]
pub(crate) use ::ai::paper::status::*;
#[allow(unused_imports)]
use serde::Serialize;

/// The outline as the user edited it on the card, kept for drafting. Notes
/// it names that the dossier doesn't have are dropped; it needs a section,
/// and every section a title.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn ai_paper_save_outline(
    doc_path: Option<String>,
    workspace_root: Option<String>,
    id: String,
    outline: Outline,
) -> Result<Outline, String> {
    ::ai::paper::status::ai_paper_save_outline(doc_path, workspace_root, id, outline).await
}

/// Paper `id` as it was kept, for its card to go on from where it stopped.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn ai_paper_status(
    doc_path: Option<String>,
    workspace_root: Option<String>,
    id: String,
) -> Result<PaperProgress, String> {
    ::ai::paper::status::ai_paper_status(doc_path, workspace_root, id).await
}
