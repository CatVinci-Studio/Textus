//! The window's calls into `plugins::metadata`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod texts;

#[allow(unused_imports)]
use super::access::{checked_root, in_folder};
#[allow(unused_imports)]
pub(crate) use ::plugins::metadata::*;
#[allow(unused_imports)]
use parse::front_matter;
#[allow(unused_imports)]
use serde::Serialize;
#[allow(unused_imports)]
use std::collections::{HashMap, HashSet};
#[allow(unused_imports)]
use std::path::{Path, PathBuf};
#[allow(unused_imports)]
use std::sync::{Arc, Mutex};

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_metadata_all(
    id: String,
    root: String,
    after: Option<u64>,
) -> Result<MetadataAll, String> {
    ::plugins::metadata::plugin_metadata_all(id, root, after).await
}

/// What one document holds now, its blocks with it - read afresh.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_metadata_get(
    id: String,
    root: String,
    path: String,
) -> Result<Option<DocumentMeta>, String> {
    ::plugins::metadata::plugin_metadata_get(id, root, path).await
}
