//! The window's calls into `ai::auth::custom_endpoint`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::ai::auth::custom_endpoint::*;
#[allow(unused_imports)]
use aicompat::providers::custom;
#[allow(unused_imports)]
use serde::Serialize;
#[allow(unused_imports)]
use std::fs;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};
#[allow(unused_imports)]
use std::sync::Mutex;
#[allow(unused_imports)]
pub(crate) use store::{is_custom_id, CustomEndpoint, FIRST_ID};
#[allow(unused_imports)]
use store::{Edit, StoredFile};

#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn custom_endpoints_status() -> Result<Vec<CustomEndpointStatus>, String> {
    ::ai::auth::custom_endpoint::custom_endpoints_status()
}

/// Saves an endpoint (`id` None: a new one) and returns its id. A missing key
/// keeps the stored one while the URL stays the same; for another URL the old
/// key is dropped rather than sent to the new host.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn set_custom_endpoint(
    id: Option<String>,
    name: String,
    base_url: String,
    api_key: Option<String>,
    model: String,
    behaves_like: Option<String>,
) -> Result<String, String> {
    ::ai::auth::custom_endpoint::set_custom_endpoint(
        id,
        name,
        base_url,
        api_key,
        model,
        behaves_like,
    )
}

#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn clear_custom_endpoint(id: String) -> Result<(), String> {
    ::ai::auth::custom_endpoint::clear_custom_endpoint(id)
}

/// The models `base_url` lists, asked with the key typed or else the stored
/// key of endpoint `id`, for the URL it was saved with only.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn fetch_custom_models(
    id: Option<String>,
    base_url: String,
    api_key: Option<String>,
) -> Result<Vec<String>, String> {
    ::ai::auth::custom_endpoint::fetch_custom_models(id, base_url, api_key).await
}
