//! What each provider takes, one row per provider id, and which search
//! route a model of it uses.

use super::*;

/// A provider id the table doesn't list - a newly added catalog entry, or
/// "custom" - speaks plain OpenAI-compatible Chat Completions.
pub(crate) const DEFAULT_CAPS: ProviderCaps = ProviderCaps {
    auto_effort: None,
    off_unless_deep: false,
    thinking: ThinkingFormat::OpenAi,
    native_search: NativeSearch::None,
    replay_reasoning: false,
    image: None,
    stream_usage: false,
    chat: ChatFields::NONE,
};

pub(crate) const PROVIDERS: &[(&str, ProviderCaps)] = &[
    (
        "openai",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::OpenAi,
            native_search: NativeSearch::ResponsesTool,
            replay_reasoning: false,
            stream_usage: true,
            image: Some(ImageApi::OpenAi),
            chat: ChatFields::NONE,
        },
    ),
    (
        "anthropic",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::Anthropic,
            native_search: NativeSearch::AnthropicTool,
            replay_reasoning: false,
            stream_usage: true,
            image: None,
            chat: ChatFields::NONE,
        },
    ),
    (
        "google",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::Gemini,
            image: Some(ImageApi::Gemini),
            stream_usage: true,
            ..DEFAULT_CAPS
        },
    ),
    (
        "deepseek",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::ThinkingType,
            native_search: NativeSearch::None,
            replay_reasoning: true,
            stream_usage: true,
            image: None,
            chat: ChatFields {
                writing_thinking_off: true,
                ..ChatFields::NONE
            },
        },
    ),
    (
        "xai",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::OpenAi,
            native_search: NativeSearch::CompatibleResponses,
            replay_reasoning: false,
            stream_usage: true,
            image: None,
            chat: ChatFields::NONE,
        },
    ),
    // Mistral rejects unknown fields, and none of its chat models think.
    (
        "mistral",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::None,
            native_search: NativeSearch::None,
            replay_reasoning: false,
            stream_usage: false,
            image: None,
            chat: ChatFields::NONE,
        },
    ),
    (
        "groq",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::OpenAi,
            native_search: NativeSearch::ChatCompletions(NativeWebSearch::Groq),
            replay_reasoning: false,
            stream_usage: true,
            image: None,
            chat: ChatFields::NONE,
        },
    ),
    (
        "openrouter",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::OpenRouter,
            native_search: NativeSearch::ChatCompletions(NativeWebSearch::OpenRouter),
            replay_reasoning: false,
            stream_usage: true,
            image: None,
            chat: ChatFields::NONE,
        },
    ),
    // OpenCode Go serves DeepSeek, Kimi and GLM models on one endpoint:
    // their thinking switch, and their thoughts handed back with each tool
    // call, which they refuse a turn without.
    (
        "opencode-go",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::ThinkingType,
            native_search: NativeSearch::None,
            replay_reasoning: true,
            stream_usage: false,
            image: None,
            chat: ChatFields::NONE,
        },
    ),
    (
        "moonshot",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::ThinkingType,
            native_search: NativeSearch::None,
            replay_reasoning: true,
            stream_usage: true,
            image: None,
            chat: ChatFields::NONE,
        },
    ),
    (
        "zhipu",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::ThinkingType,
            native_search: NativeSearch::ChatCompletions(NativeWebSearch::Zhipu),
            replay_reasoning: true,
            stream_usage: false,
            image: Some(ImageApi::Zhipu),
            chat: ChatFields::NONE,
        },
    ),
    (
        "qwen",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::Qwen,
            native_search: NativeSearch::Qwen,
            replay_reasoning: false,
            stream_usage: true,
            image: Some(ImageApi::DashScope),
            chat: ChatFields::NONE,
        },
    ),
    // MiniMax: M3 switches thinking on and off, M3.1 Flash only takes an effort.
    (
        "minimax",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::ThinkingType,
            native_search: NativeSearch::None,
            replay_reasoning: false,
            stream_usage: true,
            image: Some(ImageApi::MiniMax),
            chat: ChatFields {
                writing_effort: Some("low"),
                reasoning_split: true,
                ..ChatFields::NONE
            },
        },
    ),
    (
        "minimax-intl",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: false,
            thinking: ThinkingFormat::ThinkingType,
            native_search: NativeSearch::None,
            replay_reasoning: false,
            stream_usage: true,
            image: Some(ImageApi::MiniMax),
            chat: ChatFields {
                writing_effort: Some("low"),
                reasoning_split: true,
                ..ChatFields::NONE
            },
        },
    ),
    // Ark takes `reasoning_effort` and maps it onto the models that only
    // switch, where `thinking.type: disabled` can be refused.
    (
        "doubao",
        ProviderCaps {
            auto_effort: Some("minimal"),
            off_unless_deep: false,
            thinking: ThinkingFormat::OpenAi,
            native_search: NativeSearch::None,
            replay_reasoning: true,
            stream_usage: true,
            image: Some(ImageApi::Seedream),
            chat: ChatFields {
                writing_effort: Some("minimal"),
                agent_max_tokens: Some(16_384),
                ..ChatFields::NONE
            },
        },
    ),
    // Ollama's /v1 endpoint takes `reasoning_effort` and maps it onto its
    // own `think`: `none` is `think: false`, and no field leaves a model
    // that thinks thinking (its default since October 2025, when `none`
    // came in too; an older server that refuses it gets the request again
    // without it).
    (
        "ollama",
        ProviderCaps {
            auto_effort: None,
            off_unless_deep: true,
            stream_usage: true,
            chat: ChatFields {
                writing_effort: Some("none"),
                ..ChatFields::NONE
            },
            ..DEFAULT_CAPS
        },
    ),
    // Magpie's gateway: OpenAI-compatible, the models it pools behind it.
    ("magpie", DEFAULT_CAPS),
    ("custom", DEFAULT_CAPS),
];

/// The provider's row, or the plain OpenAI-compatible default.
pub fn provider(id: &str) -> ProviderCaps {
    PROVIDERS
        .iter()
        .find(|(p, _)| *p == id)
        .map(|(_, caps)| *caps)
        .unwrap_or(DEFAULT_CAPS)
}

/// Whether the table has a row of its own for `id`.
pub fn has_row(id: &str) -> bool {
    PROVIDERS.iter().any(|(p, _)| *p == id)
}

/// Alibaba exposes web search for newer Qwen generations through its
/// OpenAI-compatible Responses API; older qwen-plus/flash models keep the
/// Chat Completions `enable_search` switch.
pub(crate) fn qwen_uses_responses_search(model: &str) -> bool {
    ["qwen3.8-", "qwen3.7-", "qwen3.6-", "qwen3.5-", "qwen3-max"]
        .iter()
        .any(|prefix| model.starts_with(prefix))
}

/// How `provider`'s native search is switched on for `model` - never
/// [`NativeSearch::Qwen`], which is resolved here.
pub fn search_route(provider_id: &str, model: &str) -> NativeSearch {
    match provider(provider_id).native_search {
        NativeSearch::Qwen if qwen_uses_responses_search(model) => {
            NativeSearch::CompatibleResponses
        }
        NativeSearch::Qwen => NativeSearch::ChatCompletions(NativeWebSearch::Qwen),
        route => route,
    }
}
