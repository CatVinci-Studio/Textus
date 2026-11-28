//! A folder's entries as the file tree shows them, one folder or several at
//! once: the tree asks for every folder it shows open together, so a tree
//! several levels deep costs one round trip to a slow drive, not one per level.

use serde::Serialize;
use std::path::Path;
use tauri::ipc::Channel;

use super::require_non_empty;

/// Shape shared with `src/platform/bindings/files.ts` (generated) and the
/// tree's store (`src/files/tree-listings.ts`).
#[derive(Serialize)]
#[cfg_attr(test, derive(specta::Type))]
pub struct DirEntryInfo {
    name: String,
    path: String,
    is_dir: bool,
    /// Last modified, in ms since the epoch, for the tree's sort by date;
    /// None where the system doesn't say.
    modified_ms: Option<f64>,
    /// Hidden: a name starting with a dot, or on Windows a file marked hidden or
    /// system (desktop.ini).
    hidden: bool,
    /// Left out by a `.gitignore` or as build output, as the file search
    /// leaves it out; the tree shows it dimmed.
    ignored: bool,
}

/// One folder's answer in a `list_dirs`: its entries, or why it couldn't be
/// read. Shape shared with `src/files/tree-listings.ts`.
#[derive(Serialize)]
#[cfg_attr(test, derive(specta::Type))]
pub struct DirListing {
    path: String,
    entries: Option<Vec<DirEntryInfo>>,
    error: Option<String>,
}

/// Whether Windows marks `meta` hidden or system; never elsewhere.
#[cfg(windows)]
fn marked_hidden(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    meta.file_attributes() & (HIDDEN | SYSTEM) != 0
}

#[cfg(not(windows))]
fn marked_hidden(_meta: &std::fs::Metadata) -> bool {
    false
}

/// Lists the immediate children of a directory. One blocking read off the
/// async runtime, so a slow network mount doesn't stall the app.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn list_dir(path: String) -> Result<Vec<DirEntryInfo>, String> {
    require_non_empty(&path)?;
    list_soon(path).await
}

/// Lists each of `paths` at once, each answer sent to `on_listing` as it
/// comes: a slow folder holds back only itself.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn list_dirs(paths: Vec<String>, on_listing: Channel<DirListing>) -> Result<(), String> {
    let mut reads = tokio::task::JoinSet::new();
    for path in paths {
        reads.spawn(async move {
            let read = match require_non_empty(&path) {
                Ok(()) => list_soon(path.clone()).await,
                Err(e) => Err(e),
            };
            let (entries, error) = match read {
                Ok(entries) => (Some(entries), None),
                Err(error) => (None, Some(error)),
            };
            DirListing {
                path,
                entries,
                error,
            }
        });
    }
    while let Some(done) = reads.join_next().await {
        let listing = done.map_err(|e| e.to_string())?;
        on_listing.send(listing).map_err(|e| e.to_string())?;
    }
    Ok(())
}

async fn list_soon(path: String) -> Result<Vec<DirEntryInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || list_dir_now(Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

fn list_dir_now(dir: &Path) -> Result<Vec<DirEntryInfo>, String> {
    let reader = std::fs::read_dir(dir).map_err(|e| e.to_string())?;
    let ignored = crate::walk::ignored_in(dir);
    let mut items: Vec<DirEntryInfo> = Vec::new();
    for entry in reader {
        let entry = entry.map_err(|e| e.to_string())?;
        let is_dir = entry.file_type().map_err(|e| e.to_string())?.is_dir();
        let name = entry.file_name().to_string_lossy().to_string();
        let path = entry.path();
        let meta = entry.metadata().ok();
        let modified_ms = meta.as_ref().and_then(crate::walk::modified_ms);
        items.push(DirEntryInfo {
            hidden: name.starts_with('.') || meta.as_ref().is_some_and(marked_hidden),
            name,
            ignored: ignored(&path, is_dir),
            path: path.to_string_lossy().to_string(),
            is_dir,
            modified_ms,
        });
    }
    items.sort_by_cached_key(|item| (!item.is_dir, item.name.to_lowercase()));
    Ok(items)
}

#[cfg(test)]
mod tests;
