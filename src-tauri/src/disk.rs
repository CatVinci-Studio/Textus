//! The disk model's commands. The model itself is `files::disk`: every
//! document read comes with its version, every save is written over the
//! version its tab holds or not at all. Here the window's calls are handed
//! to it, the hub is told how the windows are reached, and the app's
//! caches listen to what it says changed.

pub(crate) use files::disk::{documents, hub, version};

use documents::{DocumentRead, Written};
use files::text_encoding::{DecodedText, TextEncoding};
use std::sync::Once;
use tauri::{Emitter, Manager};
use version::{DiskState, Version};

/// The app's cache of what is on disk, told by the hub what to let go: the
/// plugins' index of the documents, which calls this before it first
/// keeps anything.
pub(crate) fn tell_caches() {
    static TOLD: Once = Once::new();
    TOLD.call_once(|| {
        files::disk::caches::listen(files::disk::caches::Listener {
            changed: |path, entries| {
                crate::plugins::metadata::changed(path, entries);
            },
            outside: |reported| {
                crate::plugins::metadata::forget_outside(reported);
            },
        });
    });
}

/// Starts the hub: it sends `disk-changed` to every window, and takes the
/// app's own folders (settings, drafts, caches) as no one's news.
pub(crate) fn start(app: &tauri::AppHandle) {
    use crate::app_dirs::AppDirs;
    tell_caches();
    files::runtime::set(tauri::async_runtime::handle().inner().clone());
    let path = app.path();
    let own = [
        path.own_config_dir(),
        path.own_data_dir(),
        path.own_cache_dir(),
    ];
    let (sender, asked) = (app.clone(), app.clone());
    hub::start(hub::Host {
        own_dirs: own.into_iter().flatten().collect(),
        send: Box::new(move |changed| {
            let _ = sender.emit(hub::EVENT, changed);
        }),
        window_open: Box::new(move |label| asked.get_webview_window(label).is_some()),
    });
}

/// A document's text and the version it was read at.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn read_document(path: String) -> Result<DocumentRead, String> {
    documents::read(path).await
}

/// A far file's bytes (base64, as its provider reads them) decoded as the
/// backend decodes a document: the window's far folders read through this.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn decode_document(data: String) -> Result<DecodedText, String> {
    files::text_encoding::decode_base64(&data)
}

/// Where `path` stands now: its version, gone, or not to be looked at.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn disk_state(path: String) -> Result<DiskState, String> {
    documents::state(path).await
}

/// `text` written at `path` in `encoding` (None: UTF-8) if the file there
/// is still at `expected`; None writes whatever is there (a new file, the
/// user's Overwrite).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn write_document(
    path: String,
    text: String,
    expected: Option<Version>,
    encoding: Option<TextEncoding>,
) -> Result<Written, String> {
    documents::write(path, text, expected, encoding).await
}

/// What this window follows from now on, in place of what it followed
/// before (`files::disk::hub::follow`).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn disk_follow(
    window: tauri::WebviewWindow,
    dirs: Vec<String>,
    files: Vec<String>,
    trees: Vec<String>,
    shown: Vec<String>,
    visible: bool,
) -> Result<(), String> {
    hub::follow(
        window.label().to_string(),
        dirs,
        files,
        trees,
        shown,
        visible,
    )
    .await
}

/// The window came back to the front from another app
/// (`files::disk::hub::window_back`).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn disk_window_back(window: tauri::WebviewWindow) -> Result<(), String> {
    hub::window_back(window.label());
    Ok(())
}
