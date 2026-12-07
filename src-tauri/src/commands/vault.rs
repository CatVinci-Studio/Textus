//! The window's calls into `files::vault`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod among;

pub(crate) use files::vault::*;

/// Where an Obsidian image embed's file is, as an absolute path for the asset
/// protocol; None when it isn't an image or isn't in the vault.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn resolve_vault_image(
    doc_path: String,
    link: String,
    folder: Option<String>,
) -> Result<Option<String>, String> {
    files::vault::resolve_vault_image(doc_path, link, folder).await
}

/// The file a wikilink's or a Markdown link's note part names, as an absolute
/// path; for one that isn't there, where following it creates it.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn resolve_note_link(
    doc_path: String,
    link: String,
    folder: Option<String>,
    wiki: bool,
) -> Result<Option<NoteLinkTarget>, String> {
    files::vault::resolve_note_link(doc_path, link, folder, wiki).await
}

/// `resolve_note_link` for each of `links`, in one call: a note's
/// wikilinks, thousands of them, asked one by one cost a round trip each.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn resolve_note_links(
    doc_path: String,
    links: Vec<String>,
    folder: Option<String>,
    wiki: bool,
) -> Result<Vec<Option<NoteLinkTarget>>, String> {
    files::vault::resolve_note_links(doc_path, links, folder, wiki).await
}
