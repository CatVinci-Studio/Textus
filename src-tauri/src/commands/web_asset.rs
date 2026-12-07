//! The window's calls into `ai::web_asset`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::ai::web_asset::*;
#[allow(unused_imports)]
use serde::Deserialize;
#[allow(unused_imports)]
use std::path::PathBuf;
#[allow(unused_imports)]
use std::time::Duration;

/// `url` as the kind asked for: a stylesheet's text, or a font or picture
/// as a data URL. Only http(s) addresses on the public internet.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn web_asset(url: String, kind: WebAssetKind) -> Result<String, String> {
    ::ai::web_asset::web_asset(url, kind).await
}
