//! The window's calls into `ai::project`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::ai::memory::Remembered;
#[allow(unused_imports)]
use crate::ai::workspace::{project_dir, project_file, strip_html_comments, WORKSPACE_DIR_NAME};
#[allow(unused_imports)]
pub(crate) use ::ai::project::*;
#[allow(unused_imports)]
use base64::Engine;
use std::path::PathBuf;
#[allow(unused_imports)]
use unicode_normalization::UnicodeNormalization;

/// The project's text files, for the composer's @-mention picker.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn list_project_files(
    doc_path: Option<String>,
    workspace_root: Option<String>,
) -> Vec<String> {
    ::ai::project::list_project_files(doc_path, workspace_root).await
}

/// One project file's text, for an @-mention, under the same safety rules as
/// the agent's read_file.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn read_project_file(
    doc_path: Option<String>,
    workspace_root: Option<String>,
    path: String,
) -> Result<String, String> {
    ::ai::project::read_project_file(doc_path, workspace_root, path).await
}

/// The Memory tab's "used" marks: what the last request for the document
/// carried, or before one, what the document's text brings in by itself.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn library_use(
    doc_path: Option<String>,
    workspace_root: Option<String>,
    document: String,
) -> LibraryUse {
    ::ai::project::library_use(doc_path, workspace_root, document).await
}

/// Creates `.textus/<rel>` with `template` unless it already exists, and
/// returns its absolute path.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn ensure_project_file(
    doc_path: Option<String>,
    workspace_root: Option<String>,
    rel: String,
    template: String,
) -> Result<String, String> {
    ::ai::project::ensure_project_file(doc_path, workspace_root, rel, template).await
}

/// "Learn my style": analyses the picked samples and writes `.textus/style.md`
/// (keeping the previous one as style.previous.md). Returns its path, which the
/// frontend opens for review.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn learn_style(
    provider: String,
    model: Option<String>,
    doc_path: Option<String>,
    workspace_root: Option<String>,
    files: Vec<String>,
) -> Result<String, String> {
    ::ai::project::learn_style(provider, model, doc_path, workspace_root, files).await
}

/// Multi-select picker for the writing samples "Learn my style" analyses.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn pick_text_files(window: tauri::WebviewWindow) -> Vec<String> {
    ::files::runtime::spawn_blocking(move || {
        crate::dialogs::window_file_dialog(&window)
            .add_filter("Text", &crate::extract::TEXT_DOCUMENT_EXTENSIONS)
            .blocking_pick_files()
            .unwrap_or_default()
            .into_iter()
            .map(|p| p.to_string())
            .collect()
    })
    .await
    .unwrap_or_default()
}
/// "Import references…" and "Import a reference folder…": the picked files
/// (zips unpacked) or folder copied into the project's references/ folder,
/// which is then indexed in the background for search_references.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn import_references_picked(
    window: tauri::WebviewWindow,
    doc_path: Option<String>,
    workspace_root: Option<String>,
    folder: bool,
) -> Result<Option<ImportedReferences>, String> {
    let root = project_root(doc_path.as_deref(), workspace_root.as_deref())?;
    let picked = ::files::runtime::spawn_blocking(move || {
        let dialog = crate::dialogs::window_file_dialog(&window);
        let picked: Vec<PathBuf> = if folder {
            #[cfg(desktop)]
            let one = dialog.blocking_pick_folder();
            #[cfg(not(desktop))]
            let one: Option<tauri_plugin_dialog::FilePath> = {
                drop(dialog);
                None
            };
            one.into_iter().collect::<Vec<_>>()
        } else {
            dialog
                .add_filter("References", &reference_kinds())
                .blocking_pick_files()
                .unwrap_or_default()
        }
        .into_iter()
        .filter_map(|p| p.into_path().ok())
        .collect();
        picked
    })
    .await
    .map_err(|e| e.to_string())?;
    import_picked_references(root, picked).await
}
