//! What kind of failure an AI request's error is, decided once where the
//! failure is known - the HTTP status and the provider's error code, a
//! request that never got an answer, Textus's own "not set up" - and carried
//! at the end of the error's text as ` [ai:<kind>]`, the way Textus's own
//! errors carry their code (src-tauri/src/errors.rs). Readers ([`of`] here,
//! `aiErrorKind` in src/panels/ai/error-messages.ts) read the mark, never the words.
//!
//! The provider's words are read in one place only, [`from_text`]: for a
//! failure that comes with neither a status nor a code the table knows.

use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

/// The kinds the user is told what to do about. Same names as `AiErrorKind`
/// in src/panels/ai/error-messages.ts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ErrorKind {
    NotConfigured,
    Auth,
    WorkspaceKey,
    Balance,
    RateLimit,
    Server,
    Timeout,
    Network,
    Model,
    ContextLength,
}

use ErrorKind::*;

const NAMES: [(ErrorKind, &str); 10] = [
    (NotConfigured, "notConfigured"),
    (Auth, "auth"),
    (WorkspaceKey, "workspaceKey"),
    (Balance, "balance"),
    (RateLimit, "rateLimit"),
    (Server, "server"),
    (Timeout, "timeout"),
    (Network, "network"),
    (Model, "model"),
    (ContextLength, "contextLength"),
];

impl ErrorKind {
    pub fn name(self) -> &'static str {
        NAMES
            .iter()
            .find(|(k, _)| *k == self)
            .map(|(_, n)| *n)
            .unwrap()
    }
}

const MARK: &str = " [ai:";

/// `message` with `kind`'s mark at its end; as it was without a kind.
pub fn tagged(message: impl Into<String>, kind: Option<ErrorKind>) -> String {
    let message = message.into();
    match kind {
        Some(kind) => format!("{message}{MARK}{}]", kind.name()),
        None => message,
    }
}

/// The kind an error was marked with where it was known.
pub fn of(error: &str) -> Option<ErrorKind> {
    let (_, rest) = error.rsplit_once(MARK)?;
    let name = rest.strip_suffix(']')?;
    NAMES.iter().find(|(_, n)| *n == name).map(|(k, _)| *k)
}

/// A failed HTTP answer: the provider's error code first, then the words
/// for what a status can't tell (a used-up balance sent as a 429 or a 400, a
/// prompt too long), then the status.
pub fn from_response(status: u16, body: &str) -> Option<ErrorKind> {
    let parsed: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    from_code(&parsed)
        .or_else(|| text_kind(body, REFINES_STATUS))
        .or_else(|| from_status(status))
        .or_else(|| from_text(body))
}

/// An error object sent inside a stream after a 200: its code, else its
/// words.
pub fn from_error_object(error: &Value) -> Option<ErrorKind> {
    from_code(error).or_else(|| from_text(&error.to_string()))
}

/// A request that got no answer.
pub fn from_unsent(error: &reqwest::Error) -> Option<ErrorKind> {
    if error.is_timeout() {
        Some(Timeout)
    } else if error.is_connect() || error.is_request() || error.is_body() {
        Some(Network)
    } else {
        None
    }
}

fn from_status(status: u16) -> Option<ErrorKind> {
    match status {
        401 | 403 => Some(Auth),
        402 => Some(Balance),
        408 => Some(Timeout),
        // 529 is Anthropic's overloaded: wait and try again, as a limit.
        429 | 529 => Some(RateLimit),
        500..=599 => Some(Server),
        _ => None,
    }
}

/// Provider error codes (`error.code`, `error.type`, a top-level `code` or
/// `type`): OpenAI and the services that copy it, Anthropic.
const CODES: [(&str, ErrorKind); 13] = [
    ("insufficient_quota", Balance),
    ("billing_error", Balance),
    ("invalid_api_key", Auth),
    ("authentication_error", Auth),
    ("permission_error", Auth),
    ("context_length_exceeded", ContextLength),
    ("request_too_large", ContextLength),
    ("model_not_found", Model),
    ("rate_limit_exceeded", RateLimit),
    ("rate_limit_error", RateLimit),
    ("overloaded_error", RateLimit),
    ("api_error", Server),
    ("server_error", Server),
];

fn from_code(body: &Value) -> Option<ErrorKind> {
    ["/error/code", "/error/type", "/code", "/type"]
        .iter()
        .filter_map(|p| body.pointer(p).and_then(Value::as_str))
        .find_map(|code| CODES.iter().find(|(c, _)| *c == code).map(|(_, k)| *k))
}

/// Kinds whose words say more than the status does.
const REFINES_STATUS: &[ErrorKind] = &[ContextLength, WorkspaceKey, Balance];

/// What providers that answer only in words say, first match wins.
static WORDS: LazyLock<Vec<(ErrorKind, Regex)>> = LazyLock::new(|| {
    [
        (ContextLength, "maximum context length|context length|prompt is too long|input (is )?too long|too many tokens"),
        (WorkspaceKey, "not scoped to a workspace|anthropic-workspace-id"),
        (Balance, "payment required|insufficient[_ ](balance|quota|credits?|funds)|credit balance is too low|exceeded your current quota|arrearage|overdue|quota or balance ran out|余额不足|欠费"),
        (Auth, "invalid[_ -]?(x-)?api[_ -]?key|incorrect api key|unauthorized"),
        (RateLimit, "rate[_ ]limit|usage limit|too many requests|overloaded"),
        (Model, "model .* (does not exist|not found)|unknown model|not supported when using"),
        (Server, "internal server error|bad gateway|service unavailable|gateway timeout"),
    ]
    .into_iter()
    .map(|(kind, words)| (kind, Regex::new(&format!("(?i){words}")).unwrap()))
    .collect()
});

fn text_kind(text: &str, among: &[ErrorKind]) -> Option<ErrorKind> {
    WORDS
        .iter()
        .find(|(kind, words)| among.contains(kind) && words.is_match(text))
        .map(|(kind, _)| *kind)
}

/// The kind a provider's words say, for a failure with no status or code
/// the tables know: the one place the words are read.
pub fn from_text(text: &str) -> Option<ErrorKind> {
    text_kind(text, &NAMES.map(|(k, _)| k))
}

#[cfg(test)]
#[path = "error_kind_tests.rs"]
mod tests;
