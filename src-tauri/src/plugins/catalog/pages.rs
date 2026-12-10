//! The window's calls into `plugins::catalog::pages`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::download::download;
#[allow(unused_imports)]
pub(crate) use ::plugins::catalog::pages::*;

/// The README of plugin `id` in the catalog last fetched, in `language`
/// where it has one ("zh-Hant", then "zh"), else in English; None when it
/// has none.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_catalog_readme(id: String, language: String) -> Result<Option<String>, String> {
    ::plugins::catalog::pages::plugin_catalog_readme(id, language).await
}

/// Plugin `id`'s icon in the catalog last fetched, as a data: URL; None when
/// it has none. Fetched here: GitHub serves release files as
/// application/octet-stream, which an <img> won't draw as an SVG.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_catalog_icon(id: String) -> Result<Option<String>, String> {
    ::plugins::catalog::pages::plugin_catalog_icon(id).await
}
