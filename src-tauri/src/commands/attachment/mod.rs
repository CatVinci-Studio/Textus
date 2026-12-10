//! The window's calls into `ai::attachment`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::ai::scratch::{self, ATTACHED};
#[allow(unused_imports)]
use crate::extract::{document_text, extension_of, MAX_SOURCE_BYTES};
#[allow(unused_imports)]
pub(crate) use ::ai::attachment::*;
use std::path::PathBuf;

/// The chat composer's paste: each pasted picture or file copied and read
/// into the conversation's attachments, as the "+" button's are.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn attach_pasted(
    conversation: String,
    pasted: Vec<Pasted>,
) -> Result<Vec<ChatAttachment>, String> {
    ::ai::attachment::attach_pasted(conversation, pasted).await
}

/// The chat composer's "+" button: pick files, then copy and read each into
/// the conversation's attachments. Empty when the picker was cancelled; a
/// file that can't be read fails the whole pick, naming it.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn pick_attachment_files(
    window: tauri::WebviewWindow,
    conversation: String,
) -> Result<Vec<ChatAttachment>, String> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        crate::dialogs::window_file_dialog(&window)
            .add_filter("Documents, archives and pictures", supported_extensions())
            .add_filter("All files", &["*"])
            .blocking_pick_files()
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(paths) = picked else {
        return Ok(Vec::new());
    };
    let paths: Vec<PathBuf> = paths
        .into_iter()
        .filter_map(|p| p.into_path().ok())
        .collect();
    attach_files(conversation, paths).await
}
