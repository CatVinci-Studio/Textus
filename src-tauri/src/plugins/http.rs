//! The window's calls into `plugins::http`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::access::{downgrades, refused, running, url_allowed};
#[allow(unused_imports)]
use super::state;
#[allow(unused_imports)]
use crate::locks::locked;
#[allow(unused_imports)]
pub(crate) use ::plugins::http::*;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use std::collections::{BTreeMap, HashMap};
#[allow(unused_imports)]
use std::sync::atomic::{AtomicU64, Ordering};
#[allow(unused_imports)]
use std::sync::{LazyLock, Mutex};
#[allow(unused_imports)]
use std::time::Duration;
#[allow(unused_imports)]
use tokio::sync::oneshot;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_http(id: String, request: HttpRequest) -> Result<HttpResponse, String> {
    ::plugins::http::plugin_http(id, request).await
}

/// Whether the plugin may open `url` as a web page in a tab: the rule its
/// requests are held to, so a page reaches the hosts a fetch does and no
/// others. The window asks here rather than keep a copy of the rule.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_url_allowed(id: String, url: String) -> bool {
    ::plugins::http::plugin_url_allowed(id, url)
}

/// Stops the plugin's request named `cancel_id`, if it is still going: its
/// connection is dropped and `plugin_http` answers "cancelled".
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_http_cancel(id: String, cancel_id: String) {
    ::plugins::http::plugin_http_cancel(id, cancel_id)
}
