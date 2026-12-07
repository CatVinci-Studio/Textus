//! The window's calls into `ai::auth::claude`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::oauth::{self, OAuthProvider};
#[allow(unused_imports)]
pub(crate) use ::ai::auth::claude::*;
#[allow(unused_imports)]
use aicompat::providers::anthropic::{self, ClaudeCredential};

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn claude_login(
    on_url: tauri::ipc::Channel<String>,
) -> Result<super::AuthStatus, String> {
    ::ai::auth::claude::claude_login(::ai::sink::Sink::new(move |event| {
        on_url.send(event).is_ok()
    }))
    .await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn claude_auth_status() -> Result<super::AuthStatus, String> {
    ::ai::auth::claude::claude_auth_status()
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn claude_logout() -> Result<(), String> {
    ::ai::auth::claude::claude_logout()
}
