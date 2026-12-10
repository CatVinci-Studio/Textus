//! The window's calls into `export::image_host`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::atomic::TempDir;
#[allow(unused_imports)]
use crate::auth::keys::load_provider_key;
#[allow(unused_imports)]
pub(crate) use ::export::image_host::*;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use serde_json::Value;
#[allow(unused_imports)]
use std::time::Duration;

/// Where `host`'s token is kept, for Settings to save or clear it.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn image_host_key_id(host: ImageHost) -> &'static str {
    ::export::image_host::image_host_key_id(host)
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn upload_image(
    host: ImageHost,
    data_base64: String,
    mime: String,
    filename: String,
    endpoint: String,
    url_field: String,
) -> Result<UploadedImage, String> {
    ::export::image_host::upload_image(host, data_base64, mime, filename, endpoint, url_field).await
}
