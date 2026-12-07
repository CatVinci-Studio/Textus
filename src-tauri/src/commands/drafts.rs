//! The window's calls into `files::drafts`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::drafts::*;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn save_draft_snapshot(
    tab_id: String,
    path: Option<String>,
    content: String,
    disk_version: Option<crate::disk::version::Version>,
) -> Result<(), String> {
    files::drafts::save_draft_snapshot(tab_id, path, content, disk_version).await
}

/// The taken drafts are back in their window, each kept again under its
/// new tab: the copies set aside go.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn finish_draft_restore() -> Result<(), String> {
    files::drafts::finish_draft_restore().await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn clear_draft_snapshot(tab_id: String) -> Result<(), String> {
    files::drafts::clear_draft_snapshot(tab_id).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn clear_all_drafts() -> Result<(), String> {
    files::drafts::clear_all_drafts().await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn keep_page_tabs(text: String) {
    files::drafts::keep_page_tabs(text)
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn kept_page_tabs() -> String {
    files::drafts::kept_page_tabs()
}

/// Takes every pending draft, so at most one window claims each: each is
/// moved aside into `restoring/` (kept until the window says they are
/// back, finish_draft_restore), and one a crash left there last time comes
/// back too. One that can't be read goes to `unreadable/`, never deleted.
/// Only the `main` window's first call gets anything (see DRAFTS_CLAIMED);
/// on a phone, every page's.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn take_draft_snapshots(window: tauri::Window) -> Result<Vec<DraftSnapshot>, String> {
    files::drafts::take_draft_snapshots(window.label()).await
}
