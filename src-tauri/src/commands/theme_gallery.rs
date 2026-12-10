//! The window's calls into `plugins::theme_gallery`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::plugins::theme_gallery::*;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use serde_json::Value;
#[allow(unused_imports)]
use std::time::Duration;

/// The gallery's catalog (index.json).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn theme_gallery_catalog() -> Result<Vec<GalleryTheme>, String> {
    ::plugins::theme_gallery::theme_gallery_catalog().await
}

/// A gallery theme's stylesheet, by its catalog path. With `install`, the
/// download counts as that theme's install.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn theme_gallery_css(
    path: String,
    install: Option<GalleryInstall>,
) -> Result<String, String> {
    ::plugins::theme_gallery::theme_gallery_css(path, install).await
}

/// A gallery screenshot, by its catalog path, as a `data:` URL, so the page
/// never loads from the network itself.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn theme_gallery_preview(path: String) -> Result<String, String> {
    ::plugins::theme_gallery::theme_gallery_preview(path).await
}
