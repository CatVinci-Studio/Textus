//! The window's calls into `ai::auth::keys`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::ai::auth::keys::*;
#[allow(unused_imports)]
use std::collections::HashMap;
#[allow(unused_imports)]
use std::fs;
#[allow(unused_imports)]
use std::path::PathBuf;

#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn set_provider_api_key(provider: String, key: String) -> Result<(), String> {
    ::ai::auth::keys::set_provider_api_key(provider, key)
}

#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn provider_api_key_status(provider: String) -> Result<bool, String> {
    ::ai::auth::keys::provider_api_key_status(provider)
}

#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn clear_provider_api_key(provider: String) -> Result<(), String> {
    ::ai::auth::keys::clear_provider_api_key(provider)
}
