//! The window's calls into `ai::auth::openai_codex`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::oauth::{self, OAuthProvider};
#[allow(unused_imports)]
pub(crate) use ::ai::auth::openai_codex::*;
#[allow(unused_imports)]
use aicompat::providers::openai_codex::{self, CodexCredential};

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn codex_login(on_url: tauri::ipc::Channel<String>) -> Result<super::AuthStatus, String> {
    ::ai::auth::openai_codex::codex_login(::ai::sink::Sink::new(move |event| {
        on_url.send(event).is_ok()
    }))
    .await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn codex_auth_status() -> Result<super::AuthStatus, String> {
    ::ai::auth::openai_codex::codex_auth_status()
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn codex_logout() -> Result<(), String> {
    ::ai::auth::openai_codex::codex_logout()
}
