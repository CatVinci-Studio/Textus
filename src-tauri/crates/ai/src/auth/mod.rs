pub mod claude;
pub mod custom_endpoint;
pub mod keys;
pub mod oauth;
pub mod openai_codex;
pub mod pkce_login;

/// Whether a provider's sign-in is kept.
#[derive(serde::Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct AuthStatus {
    pub configured: bool,
}
