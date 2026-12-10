//! The window's calls into `files::vault::among`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::vault::among::*;

/// `resolve_among` as a command: one call for every link a rename, the
/// metadata index or a list of new links asks about.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn resolve_links_among(
    root: String,
    files: Vec<String>,
    asked: Vec<LinkAsked>,
) -> Result<Vec<Option<LinkTarget>>, String> {
    files::vault::among::resolve_links_among(root, files, asked).await
}
