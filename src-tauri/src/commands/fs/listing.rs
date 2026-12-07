//! The window's calls into `files::fs::listing`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::fs::listing::*;
use tauri::ipc::Channel;

/// Lists the immediate children of a directory. One blocking read off the
/// async runtime, so a slow network mount doesn't stall the app.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn list_dir(path: String) -> Result<Vec<DirEntryInfo>, String> {
    files::fs::listing::list_dir(path).await
}

/// Lists each of `paths` at once, each answer sent to `on_listing` as it
/// comes: a slow folder holds back only itself. `times`: with each entry's
/// modification time, which costs a stat per entry outside Windows; the
/// tree asks for them only to sort by date.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn list_dirs(
    paths: Vec<String>,
    times: bool,
    on_listing: Channel<DirListing>,
) -> Result<(), String> {
    files::fs::listing::list_dirs(paths, times, |listing| {
        on_listing.send(listing).map_err(|e| e.to_string())
    })
    .await
}
