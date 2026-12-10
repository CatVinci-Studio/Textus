//! The window's calls into `ai::memory::commands`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::*;
#[allow(unused_imports)]
use crate::ai::side_budget::{Side, SideBudget};
#[allow(unused_imports)]
pub(crate) use ::ai::memory::commands::*;

/// After each exchange: what to remember, update or forget, decided by the
/// conversation's own model, each change for a chip under the reply. Nothing
/// while Remember automatically is off.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn memory_pass(request: PassRequest) -> Result<Vec<Remembering>, String> {
    ::ai::memory::commands::memory_pass(request).await
}

/// After an exchange: its request offered as a skill to save, when it was a
/// procedure of its own.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn ai_offer_skill(request: OfferRequest) -> Result<Option<SkillOffer>, String> {
    ::ai::memory::commands::ai_offer_skill(request).await
}

/// The offered skill saved, for every document or this project's. Returns
/// its file's path.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn save_offered_skill(
    offer: SkillOffer, // "personal" or "project".
    scope: String,
    doc_path: Option<String>,
    workspace_root: Option<String>, // The panel modes it is to apply in.
    modes: Vec<crate::ai::agent::AgentMode>, // The warnings it was saved with were shown and saved through.
    confirmed: bool,
) -> Result<String, String> {
    ::ai::memory::commands::save_offered_skill(
        offer, // "personal" or "project".
        scope,
        doc_path,
        workspace_root, // The panel modes it is to apply in.
        modes,          // The warnings it was saved with were shown and saved through.
        confirmed,
    )
    .await
}

/// Restore in the Memory tab's Recently forgotten: puts a forgotten memory
/// or library entry back. Returns its id.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn memory_restore(
    doc_path: Option<String>,
    workspace_root: Option<String>,
    id: String,
) -> Result<String, String> {
    ::ai::memory::commands::memory_restore(doc_path, workspace_root, id).await
}

/// The chat chip's Undo: deletes what a remember call created, or writes
/// back `previous`, the file before it was updated.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn memory_undo(
    doc_path: Option<String>,
    workspace_root: Option<String>,
    id: String,
    previous: Option<String>,
) -> Result<(), String> {
    ::ai::memory::commands::memory_undo(doc_path, workspace_root, id, previous).await
}

/// "Make personal" / "Make project", in the chat chip and the Memory tab.
/// Returns the memory's new id.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn memory_move(
    doc_path: Option<String>,
    workspace_root: Option<String>,
    id: String,
    scope: String,
) -> Result<String, String> {
    ::ai::memory::commands::memory_move(doc_path, workspace_root, id, scope).await
}

/// The Memory tab's Delete, for a memory or a library entry.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn memory_delete(
    doc_path: Option<String>,
    workspace_root: Option<String>,
    id: String,
) -> Result<(), String> {
    ::ai::memory::commands::memory_delete(doc_path, workspace_root, id).await
}

/// "Remember" on a suggestion learned from revision choices: one memory
/// written as the pass writes one. A click, not the model, so it saves even
/// while Remember automatically is off.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn memory_remember(
    doc_path: Option<String>,
    workspace_root: Option<String>,
    kind: String,
    scope: String,
    text: String,
) -> Result<Remembering, String> {
    ::ai::memory::commands::memory_remember(doc_path, workspace_root, kind, scope, text).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn revision_choices_read() -> Option<serde_json::Value> {
    ::ai::memory::commands::revision_choices_read().await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn revision_choices_write(log: serde_json::Value) -> Result<(), String> {
    ::ai::memory::commands::revision_choices_write(log).await
}
