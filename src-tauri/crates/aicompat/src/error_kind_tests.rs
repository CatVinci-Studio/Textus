use super::*;

#[test]
fn a_status_says_the_kind_when_nothing_more_specific_does() {
    assert_eq!(from_response(401, "bad key"), Some(Auth));
    assert_eq!(from_response(403, "not allowed"), Some(Auth));
    assert_eq!(from_response(402, "Insufficient Balance"), Some(Balance));
    assert_eq!(from_response(429, "slow down"), Some(RateLimit));
    assert_eq!(from_response(529, "overloaded"), Some(RateLimit));
    assert_eq!(from_response(503, ""), Some(Server));
    // A 400 is the request's own fault: no kind, so the refusal ladder
    // (capabilities/refusals.rs) may try it smaller.
    assert_eq!(from_response(400, "tools are not supported"), None);
}

#[test]
fn a_provider_code_beats_the_status() {
    // A used-up balance sent as a 429 is a balance problem.
    let openai = r#"{"error":{"message":"You exceeded your current quota","type":"insufficient_quota","code":"insufficient_quota"}}"#;
    assert_eq!(from_response(429, openai), Some(Balance));
    let too_long =
        r#"{"error":{"message":"This model's maximum is 8192","code":"context_length_exceeded"}}"#;
    assert_eq!(from_response(400, too_long), Some(ContextLength));
    let anthropic =
        r#"{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}"#;
    assert_eq!(from_response(529, anthropic), Some(RateLimit));
    let missing =
        r#"{"error":{"message":"The model `x` does not exist","code":"model_not_found"}}"#;
    assert_eq!(from_response(404, missing), Some(Model));
}

#[test]
fn words_refine_a_status_only_where_the_status_cannot_tell() {
    // Services that send a balance as a 429 without a code.
    assert_eq!(
        from_response(429, "余额不足或无可用资源包,请充值。"),
        Some(Balance)
    );
    let low = r#"{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low"}}"#;
    assert_eq!(from_response(400, low), Some(Balance));
    assert_eq!(
        from_response(401, "This API key is not scoped to a workspace"),
        Some(WorkspaceKey)
    );
    assert_eq!(
        from_response(400, "prompt is too long"),
        Some(ContextLength)
    );
    assert_eq!(
        from_response(400, "Arrearage: Access denied"),
        Some(Balance)
    );
    assert_eq!(
        from_response(
            400,
            "The 'gpt-x' model is not supported when using Codex with a ChatGPT account"
        ),
        Some(Model)
    );
    // A 400 that names a 429 in its words is still the request's fault.
    assert_eq!(from_response(400, "see docs (429 is our limit)"), None);
}

#[test]
fn a_stream_error_object_reads_its_code_then_its_words() {
    let code: Value = serde_json::json!({"type": "rate_limit_error", "message": "x"});
    assert_eq!(from_error_object(&code), Some(RateLimit));
    let words: Value = serde_json::json!({"message": "Rate limit reached for requests"});
    assert_eq!(from_error_object(&words), Some(RateLimit));
    let neither: Value = serde_json::json!({"message": "something odd"});
    assert_eq!(from_error_object(&neither), None);
}

#[test]
fn the_mark_round_trips_and_is_read_from_the_end() {
    for (kind, _) in NAMES {
        assert_eq!(of(&tagged("failed", Some(kind))), Some(kind));
    }
    assert_eq!(tagged("failed", None), "failed");
    assert_eq!(of("request failed (429): slow down"), None);
    // A wrapped error keeps the mark readable.
    let inner = tagged("Claude request failed (401): bad", Some(Auth));
    assert_eq!(of(&inner), Some(Auth));
    // Words about a mark in the provider's text are not a mark.
    assert_eq!(of("odd [ai:rateLimit] then more"), None);
}
