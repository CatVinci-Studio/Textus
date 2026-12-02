//! Turns a catalog entry into actual credentials for a request, so callers
//! deal only in dialects, not per-provider auth.

use crate::ai::catalog::ProviderCatalogEntry;
use aicompat::capabilities::{NativeSearch, ThinkingLevel};
use aicompat::providers::anthropic::{self, AnthropicAuth};
use aicompat::providers::{openai_api_key, openai_codex, AgentProvider, Endpoint};
use tauri::AppHandle;

/// What a request to a provider with no key or sign-in says.
pub(crate) fn not_configured() -> String {
    aicompat::error_kind::tagged(
        "This provider isn't set up yet - configure it in Settings > Textus AI.",
        Some(aicompat::error_kind::ErrorKind::NotConfigured),
    )
}

pub enum OpenaiAuth {
    /// Browser "sign in with ChatGPT": talks to the ChatGPT backend, not the
    /// public API.
    Codex {
        access_token: String,
        account_id: String,
    },
    ApiKey(String),
}

/// What a sign-in says when there is none (auth/openai_codex.rs, claude.rs).
const NOT_LOGGED_IN: &str = "not logged in";

/// OAuth (ChatGPT sign-in) is preferred when both are configured: it's the
/// richer entitlement, and what a user who did both probably wants.
pub async fn resolve_openai_auth(app: &AppHandle) -> Result<OpenaiAuth, String> {
    match crate::auth::openai_codex::get_valid_credential(app).await {
        Ok((access_token, account_id)) => {
            return Ok(OpenaiAuth::Codex {
                access_token,
                account_id,
            })
        }
        // Signed in but its refresh failed: said as it is, not quietly
        // swapped for a pasted key (another account) or "not set up".
        Err(e) if e != NOT_LOGGED_IN => return Err(format!("ChatGPT sign-in: {e}")),
        Err(_) => {}
    }
    let key = crate::auth::keys::load_provider_key(app, "openai")?.ok_or_else(not_configured)?;
    Ok(OpenaiAuth::ApiKey(key))
}

/// Same preference order as `resolve_openai_auth`: OAuth (Claude Pro/Max
/// sign-in) first, falling back to a pasted API key.
pub async fn resolve_anthropic_auth(app: &AppHandle) -> Result<AnthropicAuth, String> {
    match crate::auth::claude::get_valid_credential(app).await {
        Ok(access_token) => return Ok(AnthropicAuth::Oauth(access_token)),
        Err(e) if e != NOT_LOGGED_IN => return Err(format!("Claude sign-in: {e}")),
        Err(_) => {}
    }
    let key = crate::auth::keys::load_provider_key(app, "anthropic")?.ok_or_else(not_configured)?;
    Ok(AnthropicAuth::ApiKey(key))
}

/// A service on this computer at another address than its usual one
/// (Magpie on another port, Ollama on another machine): the settings'
/// `providerAddresses`, by provider id, else the catalog's.
pub fn address(app: &AppHandle, provider: &str, usual: &str) -> String {
    crate::settings::read_setting(app, "providerAddresses")
        .and_then(|all| {
            all.get(provider)?
                .as_str()
                .map(str::trim)
                .map(str::to_string)
        })
        .filter(|at| at.starts_with("http://") || at.starts_with("https://"))
        .unwrap_or_else(|| usual.to_string())
}

/// Where an `openai-chat-completions` request goes, and the capability
/// row it is built by.
pub struct ChatServer {
    pub base_url: String,
    pub api_key: Option<String>,
    pub default_model: Option<String>,
    /// The capability table's key: the catalog id, or for a custom endpoint
    /// the provider it was set up as behaving like ("custom" when none).
    pub profile: String,
}

impl ChatServer {
    pub fn caps(&self) -> aicompat::capabilities::ProviderCaps {
        aicompat::capabilities::provider(&self.profile)
    }
}

/// The capability row a custom endpoint set up as behaving like `chosen` is
/// read by: that catalog provider's, when it is one spoken in this dialect;
/// else the plain OpenAI-compatible one.
pub fn custom_profile(chosen: Option<&str>) -> String {
    chosen
        .filter(|id| {
            crate::ai::catalog::find(id).is_some_and(|entry| {
                entry.dialect == "openai-chat-completions" && entry.base_url.is_some()
            })
        })
        .unwrap_or(crate::auth::custom_endpoint::FIRST_ID)
        .to_string()
}

/// The capability row `provider` is read by: its own, or for a custom
/// endpoint the one it was set up as behaving like.
pub fn profile_of(app: &AppHandle, provider: &str) -> String {
    if !crate::auth::custom_endpoint::is_custom_id(provider) {
        return provider.to_string();
    }
    let chosen = crate::auth::custom_endpoint::load_custom_endpoint(app, provider)
        .ok()
        .flatten()
        .and_then(|config| config.behaves_like);
    custom_profile(chosen.as_deref())
}

/// Resolves an `openai-chat-completions` provider. A custom endpoint is
/// entirely user-supplied, found by `provider`, its own id.
pub async fn resolve_chat_completions(
    app: &AppHandle,
    provider: &str,
    entry: &ProviderCatalogEntry,
) -> Result<ChatServer, String> {
    let Some(base_url) = entry.base_url else {
        let config = crate::auth::custom_endpoint::load_custom_endpoint(app, provider)?
            .ok_or_else(not_configured)?;
        return Ok(ChatServer {
            profile: custom_profile(config.behaves_like.as_deref()),
            base_url: config.base_url,
            api_key: config.api_key,
            default_model: Some(config.model),
        });
    };
    let base_url = address(app, entry.id, base_url);
    let api_key = crate::auth::keys::load_provider_key(app, entry.id)?;
    if api_key.is_none() && !entry.key_optional {
        return Err(not_configured());
    }
    Ok(ChatServer {
        base_url,
        api_key,
        default_model: entry.default_model.map(str::to_string),
        profile: entry.id.to_string(),
    })
}

/// The provider, credentials and model an agent request runs on; None for a
/// dialect without tool calling. `model` None is the provider's agent default.
pub async fn agent_provider(
    app: &AppHandle,
    provider: &str,
    entry: &ProviderCatalogEntry,
    model: Option<String>,
    thinking: ThinkingLevel,
    native_search: Option<NativeSearch>,
) -> Result<Option<AgentProvider>, String> {
    let mut profile = entry.id.to_string();
    let (model, endpoint) = match entry.dialect {
        "openai-responses" => match resolve_openai_auth(app).await? {
            OpenaiAuth::Codex {
                access_token,
                account_id,
            } => (
                // Clamped, not just defaulted: a model saved while the
                // API-key auth method was active is a hard 400 here.
                openai_codex::usable_model(
                    model.as_deref(),
                    entry
                        .agent_default_model
                        .unwrap_or(openai_codex::COMPLETION_MODEL),
                )
                .to_string(),
                Endpoint::Codex {
                    access_token,
                    account_id,
                    originator: crate::app_identity::ORIGINATOR.to_string(),
                },
            ),
            OpenaiAuth::ApiKey(api_key) => (
                model.unwrap_or_else(|| {
                    entry
                        .agent_default_model
                        .unwrap_or(openai_api_key::PUBLIC_API_MODEL)
                        .to_string()
                }),
                Endpoint::OpenaiApiKey { api_key },
            ),
        },
        "anthropic-messages" => {
            let auth = resolve_anthropic_auth(app).await?;
            (
                model.unwrap_or_else(|| {
                    entry
                        .agent_default_model
                        .unwrap_or(anthropic::COMPLETION_MODEL)
                        .to_string()
                }),
                Endpoint::Anthropic { auth },
            )
        }
        "openai-chat-completions" => {
            let server = resolve_chat_completions(app, provider, entry).await?;
            let model = model
                .or_else(|| entry.agent_default_model.map(str::to_string))
                .or(server.default_model.clone())
                .ok_or_else(not_configured)?;
            let caps = server.caps();
            profile = server.profile;
            (
                model,
                Endpoint::ChatCompletions {
                    base_url: server.base_url,
                    api_key: server.api_key,
                    fields: caps.chat,
                    stream_usage: caps.stream_usage,
                },
            )
        }
        _ => return Ok(None),
    };
    Ok(Some(AgentProvider {
        id: profile,
        model,
        endpoint,
        thinking,
        native_search,
        enforce_binding: false,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_custom_endpoint_is_read_by_the_provider_it_behaves_like() {
        assert_eq!(custom_profile(Some("deepseek")), "deepseek");
        assert_eq!(custom_profile(Some("doubao")), "doubao");
        // Not a chat-completions catalog provider, or nothing chosen: the
        // plain OpenAI-compatible row.
        for chosen in [None, Some("anthropic"), Some("custom:ab12"), Some("nope")] {
            assert_eq!(custom_profile(chosen), "custom", "{chosen:?}");
        }
        assert_eq!(
            aicompat::capabilities::provider(&custom_profile(Some("doubao")))
                .chat
                .agent_max_tokens,
            Some(16_384)
        );
    }
}
