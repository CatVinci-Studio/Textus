use super::*;

fn efforts(values: &[&str]) -> Vec<String> {
    values.iter().map(|v| v.to_string()).collect()
}

#[test]
fn the_generated_table_knows_the_pinned_models() {
    assert_eq!(
        model_reasoning("anthropic", "claude-haiku-5-5"),
        ModelReasoning::Options {
            toggle: true,
            efforts: efforts(&["low", "medium", "high", "xhigh", "max"]),
            budget: None,
        }
    );
    assert_eq!(
        model_reasoning("mistral", "codestral-latest"),
        ModelReasoning::No
    );
    assert_eq!(
        model_reasoning("custom", "my-model"),
        ModelReasoning::Unknown
    );
}

#[test]
fn deep_thinking_is_offered_only_where_it_changes_something() {
    assert!(can_think_deeper("anthropic", "claude-sonnet-5-5"));
    assert!(can_think_deeper("deepseek", "deepseek-v4-pro"));
    assert!(can_think_deeper("zhipu", "glm-4.7-flash"));
    assert!(can_think_deeper("ollama", "qwen3:8b"));
    assert!(!can_think_deeper("mistral", "mistral-large-latest"));
    assert!(!can_think_deeper("openai", "gpt-4o"));
}

#[test]
fn streamed_usage_is_asked_for_only_where_the_server_takes_it() {
    assert!(provider("deepseek").stream_usage && provider("doubao").stream_usage);
    assert!(!provider("mistral").stream_usage, "rejects unknown fields");
    assert!(!provider("custom").stream_usage && !provider("new-entry").stream_usage);
}

/// Ollama's row is the exception: ollama_thinks_only_when_deep_thinking_is_asked.
#[test]
fn auto_sends_nothing() {
    for (provider, model) in [
        ("openai", "gpt-6.1-sol"),
        ("anthropic", "claude-sonnet-5-5"),
        ("deepseek", "deepseek-v4-pro"),
        ("qwen", "qwen3.7-plus"),
    ] {
        assert!(!plan(provider, model, ThinkingLevel::Auto).sends_parameters());
    }
}

#[test]
fn auto_turns_ark_down_to_minimal_where_the_model_takes_it() {
    let seed = plan("doubao", "doubao-seed-2-1-pro-260628", ThinkingLevel::Auto);
    assert_eq!(seed.effort.as_deref(), Some("minimal"));
    // Deep still asks for more.
    assert_eq!(
        plan("doubao", "doubao-seed-2-1-pro-260628", ThinkingLevel::Deep)
            .effort
            .as_deref(),
        Some("high")
    );
    // A model the table doesn't know: the provider's default.
    assert!(!plan("doubao", "doubao-unknown", ThinkingLevel::Auto).sends_parameters());
}

#[test]
fn deep_asks_for_high_never_xhigh_or_max() {
    assert_eq!(
        plan("openai", "gpt-6.1-sol", ThinkingLevel::Deep).effort,
        Some("high".into())
    );
    assert_eq!(
        deep_effort(&efforts(&["low", "medium", "xhigh"])),
        Some("medium".into())
    );
    assert_eq!(
        deep_effort(&efforts(&["low", "high", "max"])),
        Some("high".into())
    );
}

#[test]
fn fast_turns_thinking_off_or_down_as_far_as_the_model_allows() {
    // Luna can be switched off; Sol bottoms out at low.
    let luna = plan("openai", "gpt-6-luna", ThinkingLevel::Fast);
    assert_eq!(luna.on, Some(false));
    let sol = plan("openai", "gpt-6.1-sol", ThinkingLevel::Fast);
    assert_eq!(sol.effort.as_deref(), Some("low"));
    // Haiku 5.5 switches off; Sonnet 5.5 can't, so low effort.
    assert_eq!(
        plan("anthropic", "claude-haiku-5-5", ThinkingLevel::Fast).on,
        Some(false)
    );
    assert_eq!(
        plan("anthropic", "claude-sonnet-5-5", ThinkingLevel::Fast)
            .effort
            .as_deref(),
        Some("low")
    );
    // A model the table doesn't know keeps its default.
    assert!(!plan("custom", "local", ThinkingLevel::Fast).sends_parameters());
}

fn chat_body(thinking: &Thinking) -> Value {
    let mut body = json!({"model": "m"});
    thinking.apply_chat_completions(&mut body);
    body
}

/// Ollama's local models think unasked, for minutes on a small machine
/// (#952): Deep thinking off says `none`, its `think: false`, on any model.
#[test]
fn ollama_thinks_only_when_deep_thinking_is_asked() {
    for model in ["qwen3.5:4b", "deepseek-r1:7b", "llama3.2:3b"] {
        for level in [ThinkingLevel::Auto, ThinkingLevel::Fast] {
            let body = chat_body(&plan("ollama", model, level));
            assert_eq!(body["reasoning_effort"], "none", "{model} {level:?}");
        }
        let deep = chat_body(&plan("ollama", model, ThinkingLevel::Deep));
        assert_eq!(deep["reasoning_effort"], "high", "{model}");
    }
    // A server that refuses it gets the request again without it.
    assert!(plan("ollama", "qwen3.5:4b", ThinkingLevel::Auto).sends_parameters());
    // Every other row still leaves Auto to the provider.
    assert!(!plan("custom", "qwen3.5:4b", ThinkingLevel::Auto).sends_parameters());
    assert!(!plan("magpie", "qwen3.5:4b", ThinkingLevel::Auto).sends_parameters());
}

#[test]
fn each_chat_completions_format_has_its_own_fields() {
    let openai = chat_body(&plan("groq", "openai/gpt-oss-120b", ThinkingLevel::Deep));
    assert_eq!(openai["reasoning_effort"], "high");

    let deepseek = chat_body(&plan("deepseek", "deepseek-v4-pro", ThinkingLevel::Deep));
    assert_eq!(deepseek["thinking"]["type"], "enabled");
    assert_eq!(deepseek["reasoning_effort"], "high");
    let deepseek_fast = chat_body(&plan("deepseek", "deepseek-v4-pro", ThinkingLevel::Fast));
    assert_eq!(deepseek_fast["thinking"]["type"], "disabled");
    assert!(deepseek_fast.get("reasoning_effort").is_none());

    let qwen = chat_body(&plan("qwen", "qwen3.7-plus", ThinkingLevel::Deep));
    assert_eq!(qwen["enable_thinking"], true);
    assert_eq!(qwen["thinking_budget"], DEEP_BUDGET);
    let qwen_fast = chat_body(&plan("qwen", "qwen3.8-flash", ThinkingLevel::Fast));
    assert_eq!(qwen_fast["enable_thinking"], false);
    assert!(qwen_fast.get("thinking_budget").is_none());

    let glm = chat_body(&plan("zhipu", "glm-4.7-flash", ThinkingLevel::Deep));
    assert_eq!(glm["thinking"]["type"], "enabled");
    let kimi = chat_body(&plan("moonshot", "kimi-k3", ThinkingLevel::Deep));
    assert_eq!(kimi["reasoning_effort"], "high");

    let router = chat_body(&plan("openrouter", "openrouter/auto", ThinkingLevel::Deep));
    assert_eq!(router["reasoning"]["effort"], "high");

    let gemini = chat_body(&plan("google", "gemini-3.8-flash", ThinkingLevel::Fast));
    assert_eq!(
        gemini["extra_body"]["google"]["thinking_config"],
        json!({"thinking_level": "low", "include_thoughts": true})
    );
    assert!(gemini.get("reasoning_effort").is_none());

    let mistral = chat_body(&plan(
        "mistral",
        "mistral-large-latest",
        ThinkingLevel::Deep,
    ));
    assert_eq!(mistral, json!({"model": "m"}));
}

#[test]
fn responses_requests_ask_for_a_summary_when_deep() {
    let mut body = json!({});
    plan("openai", "gpt-6.1-sol", ThinkingLevel::Deep).apply_responses(&mut body);
    assert_eq!(
        body["reasoning"],
        json!({"effort": "high", "summary": "auto"})
    );
    let mut fast = json!({});
    plan("openai", "gpt-6-luna", ThinkingLevel::Fast).apply_responses(&mut fast);
    assert_eq!(fast["reasoning"], json!({"effort": "none"}));
}

#[test]
fn claude_gets_adaptive_thinking_and_an_effort() {
    let mut deep = json!({"max_tokens": 16384});
    let beta =
        plan("anthropic", "claude-sonnet-5-5", ThinkingLevel::Deep).apply_anthropic(&mut deep);
    assert!(!beta);
    assert_eq!(
        deep["thinking"],
        json!({"type": "adaptive", "display": "summarized"})
    );
    assert_eq!(deep["output_config"]["effort"], "high");

    let mut fast = json!({"max_tokens": 16384});
    plan("anthropic", "claude-haiku-5-5", ThinkingLevel::Fast).apply_anthropic(&mut fast);
    assert_eq!(fast["thinking"], json!({"type": "disabled"}));
    assert!(fast.get("output_config").is_none());

    // A budget model: max_tokens grows by the budget it must exceed.
    let old = Thinking {
        format: Some(ThinkingFormat::Anthropic),
        budget: Some(DEEP_BUDGET),
        show: true,
        ..Thinking::default()
    };
    let mut body = json!({"max_tokens": 16384});
    old.apply_anthropic(&mut body);
    assert_eq!(body["thinking"]["budget_tokens"], DEEP_BUDGET);
    assert_eq!(body["max_tokens"], 16384 + DEEP_BUDGET);

    let mut auto = json!({"max_tokens": 16384});
    plan("anthropic", "claude-sonnet-5-5", ThinkingLevel::Auto).apply_anthropic(&mut auto);
    assert_eq!(auto, json!({"max_tokens": 16384}));
}

#[test]
fn a_refused_parameter_is_retried_without_and_not_sent_again() {
    let thinking = plan("custom", "refuses-effort", ThinkingLevel::Deep);
    assert!(thinking.sends_parameters());
    let sent = std::cell::RefCell::new(Vec::new());
    let result = crate::block_on(with_fallback(
        "custom",
        "refuses-effort",
        &[Feature::Thinking, Feature::Streaming],
        |dropped| {
            sent.borrow_mut().push(dropped.clone());
            async move {
                if dropped.contains(&Feature::Thinking) {
                    Ok("answer")
                } else {
                    Err("Custom endpoint request failed (400 Bad Request): {\"error\":\"Unrecognized request argument supplied: reasoning_effort\"}".to_string())
                }
            }
        },
    ));
    assert_eq!(result.unwrap(), "answer");
    assert_eq!(*sent.borrow(), [vec![], vec![Feature::Thinking]]);
    assert!(refused("custom", "refuses-effort", Feature::Thinking));
    assert!(!refused("custom", "refuses-effort", Feature::Streaming));
}

/// Dropping thinking didn't help, dropping streaming did: streaming is the
/// one remembered, and the thinking stays asked for.
#[test]
fn the_feature_whose_drop_got_through_is_the_one_remembered() {
    let result = crate::block_on(with_fallback(
        "custom",
        "refuses-streaming",
        &[Feature::Thinking, Feature::Streaming],
        |dropped| async move {
            if dropped.contains(&Feature::Streaming) {
                Ok(())
            } else {
                Err("Custom endpoint request failed (400 Bad Request): stream".to_string())
            }
        },
    ));
    assert!(result.is_ok());
    assert!(refused("custom", "refuses-streaming", Feature::Streaming));
    assert!(!refused("custom", "refuses-streaming", Feature::Thinking));
}

#[test]
fn qwen_search_endpoint_tracks_model_generation() {
    for model in ["qwen3.7-plus", "qwen3.5-flash", "qwen3-max"] {
        assert_eq!(
            search_route("qwen", model),
            NativeSearch::CompatibleResponses
        );
    }
    for model in ["qwen-plus", "qwen-flash"] {
        assert_eq!(
            search_route("qwen", model),
            NativeSearch::ChatCompletions(NativeWebSearch::Qwen)
        );
    }
    assert_eq!(
        search_route("xai", "grok-4.7"),
        NativeSearch::CompatibleResponses
    );
    assert_eq!(
        search_route("deepseek", "deepseek-v4-pro"),
        NativeSearch::None
    );
}

/// A failed answer as `http::succeeded` gives it.
fn failed(status: u16, body: &str) -> String {
    crate::error_kind::tagged(
        format!("Custom endpoint request failed ({status}): {body}"),
        crate::error_kind::from_response(status, body),
    )
}

#[test]
fn only_a_request_refused_as_made_is_tried_again() {
    for refused in [
        failed(400, "stream not supported"),
        failed(422, "bad field"),
        // Its words don't matter: a 400 that names no thinking field.
        failed(400, "something about a summary"),
    ] {
        assert!(refused_as_made(&refused), "{refused}");
    }
    for kept in [
        failed(401, "bad key"),
        failed(403, "not allowed"),
        failed(429, "slow down"),
        failed(402, "payment required"),
        failed(500, "oops"),
        failed(400, "prompt is too long"),
        failed(404, r#"{"error":{"code":"model_not_found"}}"#),
        "The model hit its output limit in the middle of an edit.".into(),
        "The connection ended in the middle of the reply. Try again.".into(),
    ] {
        assert!(!refused_as_made(&kept), "{kept}");
    }
}

#[test]
fn a_refusal_is_remembered_only_when_the_request_without_goes_through() {
    let sent = std::cell::RefCell::new(0);
    let result: Result<(), String> = crate::block_on(with_fallback(
        "custom",
        "fails-either-way",
        &[Feature::Thinking],
        |_| {
            *sent.borrow_mut() += 1;
            async { Err("Custom endpoint request failed (400 Bad Request): bad image".to_string()) }
        },
    ));
    assert!(result.is_err());
    assert_eq!(*sent.borrow(), 2);
    assert!(plan("custom", "fails-either-way", ThinkingLevel::Deep).sends_parameters());
}
