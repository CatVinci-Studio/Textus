//! ChatGPT (Plus/Pro) sign-in, with the Codex CLI's own OAuth client id.

use super::oauth::{self, OAuthProvider};
use aicompat::providers::openai_codex::{self, CodexCredential};

pub const FILE: &str = "auth-codex.json";

pub struct ChatGpt;

static REFRESHING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

impl OAuthProvider for ChatGpt {
    const FILE: &'static str = FILE;
    const NAME: &'static str = "ChatGPT";
    const CALLBACK_PORT: u16 = openai_codex::CALLBACK_PORT;
    type Cred = CodexCredential;

    fn authorize() -> Result<(String, String, String), String> {
        openai_codex::build_authorize_request(crate::app_identity::ORIGINATOR)
    }
    async fn exchange(
        code: String,
        _state: String,
        verifier: String,
    ) -> Result<CodexCredential, String> {
        openai_codex::exchange_code(&code, &verifier).await
    }
    async fn refresh(token: String) -> Result<CodexCredential, String> {
        openai_codex::refresh(&token).await
    }
    fn expires(cred: &CodexCredential) -> i64 {
        cred.expires
    }
    fn refresh_token(cred: &CodexCredential) -> &str {
        &cred.refresh
    }
    fn refreshing() -> &'static tokio::sync::Mutex<()> {
        &REFRESHING
    }
}

pub async fn codex_login(on_url: crate::sink::Sink<String>) -> Result<super::AuthStatus, String> {
    oauth::login::<ChatGpt>(on_url).await
}

pub fn codex_auth_status() -> Result<super::AuthStatus, String> {
    oauth::status::<ChatGpt>()
}

/// Whether a ChatGPT sign-in is stored (it may still need refreshing).
pub fn signed_in() -> bool {
    oauth::signed_in::<ChatGpt>()
}

pub fn codex_logout() -> Result<(), String> {
    oauth::logout::<ChatGpt>()
}

/// A valid (access token, account id) pair, refreshed first when it is
/// about to lapse.
pub async fn get_valid_credential() -> Result<(String, String), String> {
    let cred = oauth::valid::<ChatGpt>().await?;
    Ok((cred.access, cred.account_id))
}
