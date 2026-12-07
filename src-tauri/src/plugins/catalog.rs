//! The window's calls into `plugins::catalog`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod pages;
pub(crate) mod skills;

#[allow(unused_imports)]
use super::install::MAX_PACKAGE_BYTES as MAX_PACKAGE;
#[allow(unused_imports)]
use super::{install, state};
#[allow(unused_imports)]
use crate::ext_stats;
#[allow(unused_imports)]
pub(crate) use ::plugins::catalog::*;
#[allow(unused_imports)]
use download::{checked, download_counted, fetch, hex};
#[allow(unused_imports)]
use pages::readme_for;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use serde_json::Value;
#[allow(unused_imports)]
use sha2::{Digest, Sha256};
#[allow(unused_imports)]
use skills::{install_skill_in, SKILL_EXISTS};
#[allow(unused_imports)]
use std::sync::Mutex;

/// The catalog, fetched now and kept for next time.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_catalog() -> Result<Vec<CatalogEntry>, String> {
    ::plugins::catalog::plugin_catalog().await
}

/// The catalog as last fetched, shown while a fresh one loads. Installing from
/// it is safe: a version's package never changes, so its checksum holds.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_catalog_cached() -> Option<Vec<CatalogEntry>> {
    ::plugins::catalog::plugin_catalog_cached()
}

/// Installs `id` from the catalog last fetched after checking its package,
/// marked Official when the catalog says it is CatVinci's.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_install_catalog(id: String) -> Result<install::InstalledPlugin, String> {
    ::plugins::catalog::plugin_install_catalog(id).await
}

/// The Textus a plugin's engine range asks for, when not this one: for a
/// plugin written in Create mode, before it is installed.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_needs_textus(range: String) -> Option<String> {
    ::plugins::catalog::plugin_needs_textus(range)
}
