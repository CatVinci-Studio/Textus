//! The window's calls into `plugins::manifest`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::plugins::manifest::*;
#[allow(unused_imports)]
use serde_json::Value;
#[allow(unused_imports)]
use types::PluginManifest;

/// A manifest Textus AI wrote, read as an installed one would be: what the
/// window shows of it before it is installed.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_manifest_read(text: String) -> Result<PluginManifest, String> {
    ::plugins::manifest::plugin_manifest_read(text)
}
