//! The window's calls into `files::fs::dropped`: each hands over what it was given
//! and gives back the answer.

use files::fs::SavedImage;

/// Copies `source` into the folder a pasted picture of `doc_path` would go
/// to (a vault's attachment folder, else Settings > Images > Folder), under
/// its own name - numbered when another file has it, the same one if it is
/// there already - and returns the link to write. Its TypeScript side is
/// `copiedFileLink` in src/shell/file-drop/dropped-markdown.ts.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn save_dropped_file(
    doc_path: String,
    source: String,
    folder: String,
) -> Result<SavedImage, String> {
    files::fs::dropped::save_dropped_file(doc_path, source, folder).await
}
