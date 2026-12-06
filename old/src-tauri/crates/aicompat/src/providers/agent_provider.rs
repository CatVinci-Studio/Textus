//! One agent step against whichever provider a request goes to: picks the
//! dialect, plans the step's thinking parameters, and turns on the
//! provider's own web search in that dialect's shape.

use crate::agent::{AgentTurn, EventSink, StepResult, StepUsage, ToolSpec};
use crate::capabilities::{self, Feature, NativeSearch, Thinking, ThinkingLevel};
use crate::providers::anthropic::{self, AnthropicAuth};
use crate::providers::{custom, openai_api_key, openai_codex, openai_responses_compatible};

/// Where an agent step goes, with the credentials it needs.
#[derive(Clone)]
pub enum Endpoint {
    /// ChatGPT sign-in: the ChatGPT backend's Responses API.
    Codex {
        access_token: String,
        account_id: String,
        /// The `originator` header the ChatGPT backend expects.
        originator: String,
    },
    /// The public OpenAI Responses API, with an API key.
    OpenaiApiKey { api_key: String },
    /// Claude's Messages API, by sign-in or API key.
    Anthropic { auth: AnthropicAuth },
    /// An OpenAI-compatible Chat Completions server - a catalog provider or
    /// the user's custom endpoint.
    ChatCompletions {
        base_url: String,
        api_key: Option<String>,
        /// The provider's row's [`capabilities::ChatFields`].
        fields: capabilities::ChatFields,
        /// See `ProviderCaps::stream_usage`.
        stream_usage: bool,
    },
}

/// The provider, model and settings one agent request runs on. Built once
/// per request; [`AgentProvider::step`] is what the loop calls each step.
#[derive(Clone)]
pub struct AgentProvider {
    /// The catalog id - the capability table's key for thinking and search.
    pub id: String,
    pub model: String,
    pub endpoint: Endpoint,
    /// How hard the model thinks, planned per step.
    pub thinking: ThinkingLevel,
    /// The provider's own web search, when the request searches with it.
    pub native_search: Option<NativeSearch>,
    /// Live eval only: see [`Thinking::enforce_binding`].
    pub enforce_binding: bool,
}

impl AgentProvider {
    /// The server requests go to, which is what learns refusals: a
    /// compatible server by its address, a first-party API by its id.
    pub fn server(&self) -> &str {
        match &self.endpoint {
            Endpoint::ChatCompletions { base_url, .. } => base_url,
            _ => &self.id,
        }
    }

    /// Whether the model takes tools: the first-party APIs always do; a
    /// Chat Completions model as the table says, unless it refused them
    /// earlier this session. None: not known, so a request refused as made
    /// may be one it can't take tools in.
    pub fn takes_tools(&self) -> Option<bool> {
        if !matches!(self.endpoint, Endpoint::ChatCompletions { .. }) {
            return Some(true);
        }
        if capabilities::refused(self.server(), &self.model, Feature::Tools) {
            return Some(false);
        }
        capabilities::model_tools(&self.id, &self.model)
    }

    /// One round trip: the model's answer to `history`, streamed through
    /// `on_event`, and the step's token usage where the provider reports it.
    /// A step refused as made is sent again without thinking parameters, then
    /// (where streaming is optional) unstreamed; what the server refused is
    /// not sent again ([`capabilities::with_fallback`]).
    pub async fn step(
        &self,
        instructions: &str,
        history: &[AgentTurn],
        tools: &[ToolSpec],
        on_event: EventSink<'_>,
    ) -> Result<(StepResult, Option<StepUsage>), String> {
        let table = capabilities::plan(&self.id, &self.model, self.thinking);
        let plan = Thinking {
            enforce_binding: self.enforce_binding,
            ..match capabilities::refused(self.server(), &self.model, Feature::Thinking) {
                true => table.without_parameters(),
                false => table,
            }
        };
        let streams = self.streams();
        let mut droppable = Vec::new();
        if plan.sends_parameters() {
            droppable.push(Feature::Thinking);
        }
        if streams {
            droppable.push(Feature::Streaming);
        }
        capabilities::with_fallback(self.server(), &self.model, &droppable, |dropped| {
            let plan = if dropped.contains(&Feature::Thinking) {
                plan.without_parameters()
            } else {
                plan.clone()
            };
            let stream = streams && !dropped.contains(&Feature::Streaming);
            async move {
                self.step_once(instructions, history, tools, &plan, stream, on_event)
                    .await
            }
        })
        .await
    }

    /// Whether a Chat Completions step streams: `stream` support varies
    /// across compatible servers, so it is the one dialect where it may be
    /// dropped - unless this model already refused it.
    fn streams(&self) -> bool {
        matches!(self.endpoint, Endpoint::ChatCompletions { .. })
            && self.native_search != Some(NativeSearch::CompatibleResponses)
            && !capabilities::refused(self.server(), &self.model, Feature::Streaming)
    }

    async fn step_once(
        &self,
        instructions: &str,
        history: &[AgentTurn],
        tools: &[ToolSpec],
        thinking: &Thinking,
        stream: bool,
        on_event: EventSink<'_>,
    ) -> Result<(StepResult, Option<StepUsage>), String> {
        let model = self.model.as_str();
        let searches = self.native_search.is_some();
        let step = match &self.endpoint {
            Endpoint::Codex {
                access_token,
                account_id,
                originator,
            } => {
                openai_codex::agent_step(
                    access_token,
                    account_id,
                    originator,
                    instructions,
                    history,
                    tools,
                    searches,
                    thinking,
                    model,
                    on_event,
                )
                .await
            }
            Endpoint::OpenaiApiKey { api_key } => {
                openai_api_key::agent_step(
                    api_key,
                    instructions,
                    history,
                    tools,
                    searches,
                    thinking,
                    model,
                    on_event,
                )
                .await
            }
            Endpoint::Anthropic { auth } => {
                return anthropic::agent_step(
                    auth,
                    instructions,
                    history,
                    tools,
                    searches,
                    thinking,
                    model,
                    on_event,
                )
                .await
                .map(|(step, usage)| (step, Some(usage)));
            }
            Endpoint::ChatCompletions {
                base_url,
                api_key,
                fields,
                stream_usage,
            } => {
                let api_key = api_key.as_deref();
                // xAI searches only on its /responses endpoint.
                if self.native_search == Some(NativeSearch::CompatibleResponses) {
                    openai_responses_compatible::agent_step(
                        base_url,
                        api_key,
                        model,
                        instructions,
                        history,
                        tools,
                        true,
                        thinking,
                        on_event,
                    )
                    .await
                } else {
                    let native = match self.native_search {
                        Some(NativeSearch::ChatCompletions(switch)) => Some(switch),
                        _ => None,
                    };
                    if stream {
                        custom::agent_step_streaming(
                            base_url,
                            api_key,
                            model,
                            instructions,
                            history,
                            tools,
                            native,
                            *fields,
                            thinking,
                            *stream_usage,
                            on_event,
                        )
                        .await
                    } else {
                        custom::agent_step(
                            base_url,
                            api_key,
                            model,
                            instructions,
                            history,
                            tools,
                            native,
                            *fields,
                            thinking,
                            on_event,
                        )
                        .await
                    }
                }
            }
        };
        step
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn on(endpoint: Endpoint) -> AgentProvider {
        AgentProvider {
            id: "test".into(),
            model: "m".into(),
            endpoint,
            thinking: ThinkingLevel::Auto,
            native_search: None,
            enforce_binding: false,
        }
    }

    #[test]
    fn tool_support_is_known_from_the_table_or_learned() {
        assert_eq!(
            on(Endpoint::Anthropic {
                auth: AnthropicAuth::ApiKey("k".into()),
            })
            .takes_tools(),
            Some(true)
        );
        let compatible = |id: &str, model: &str| AgentProvider {
            id: id.into(),
            model: model.into(),
            ..on(Endpoint::ChatCompletions {
                base_url: "http://localhost:11434/v1".into(),
                api_key: None,
                fields: capabilities::ChatFields::NONE,
                stream_usage: false,
            })
        };
        assert_eq!(
            compatible("deepseek", "deepseek-v4-pro").takes_tools(),
            Some(true)
        );
        assert_eq!(compatible("custom", "llama-9").takes_tools(), None);
        let local = compatible("custom", "llama-9");
        capabilities::remember_refusal(local.server(), "llama-9", Feature::Tools);
        assert_eq!(compatible("custom", "llama-9").takes_tools(), Some(false));
        // Learned of one server, not of every server read by its row: a
        // custom endpoint behaving like DeepSeek is not DeepSeek.
        let proxy = AgentProvider {
            endpoint: Endpoint::ChatCompletions {
                base_url: "http://localhost:8080/v1".into(),
                api_key: None,
                fields: capabilities::ChatFields::NONE,
                stream_usage: false,
            },
            ..compatible("deepseek", "deepseek-v4-pro")
        };
        capabilities::remember_refusal(proxy.server(), "deepseek-v4-pro", Feature::Tools);
        assert_eq!(proxy.takes_tools(), Some(false));
        assert_eq!(
            compatible("deepseek", "deepseek-v4-pro").takes_tools(),
            Some(true)
        );
    }
}
