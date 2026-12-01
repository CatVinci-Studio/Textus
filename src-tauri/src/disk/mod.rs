//! The app's model of the disk: every document read comes with its
//! version, every save is written over the version its tab holds or not
//! at all, and the app's own moves are remembered for saves on their way.
//! The window holds versions; it never compares times.

pub(crate) mod caches;
pub(crate) mod documents;
pub(crate) mod hub;
pub(crate) mod moves;
pub(crate) mod version;
pub(crate) mod volumes;

use documents::{DocumentRead, Written};
use std::path::{Path, PathBuf};
use version::{DiskState, Version};

/// A document's text and the version it was read at. Off the async
/// runtime: a read can wait on a slow share.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn read_document(app: tauri::AppHandle, path: String) -> Result<DocumentRead, String> {
    crate::commands::fs::require_non_empty(&path)?;
    crate::commands::fs::not_a_secret(&app, &path)?;
    blocking(move || documents::read_now(Path::new(&path)).map_err(|e| e.to_string())).await
}

/// Where `path` stands now: its version, gone, or not to be looked at.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn disk_state(path: String) -> Result<DiskState, String> {
    crate::commands::fs::require_non_empty(&path)?;
    blocking(move || Ok(DiskState::of(Path::new(&path)))).await
}

/// `text` written at `path` if the file there is still at `expected`;
/// None writes whatever is there (a new file, the user's Overwrite).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn write_document(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    path: String,
    text: String,
    expected: Option<Version>,
) -> Result<Written, String> {
    crate::commands::fs::require_non_empty(&path)?;
    crate::commands::fs::not_a_secret(&app, &path)?;
    let by = window.label().to_string();
    let path = PathBuf::from(path);
    blocking(move || {
        documents::write_now(&path, text.as_bytes(), expected.as_ref(), Some(&by))
            .map_err(|e| e.to_string())
    })
    .await
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}
