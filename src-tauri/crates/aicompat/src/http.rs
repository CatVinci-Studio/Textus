//! Shared HTTP client construction for every provider request. A GUI app
//! launched from Finder doesn't inherit HTTPS_PROXY, so the proxy follows
//! the system's network settings, or the app's own, mirrored here from the
//! frontend.

use crate::system_proxy::system_proxy;
use std::sync::RwLock;
use std::time::Duration;

/// Where requests go: the system's proxy, straight out, or a proxy the
/// user set.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Route {
    /// The proxy the system's network settings name (and HTTPS_PROXY and
    /// the like), as a browser follows it; direct when there is none.
    System,
    Direct,
    Via(String),
}

// Tests run against servers on this computer, whatever its proxy.
static ROUTE: RwLock<Route> = RwLock::new(if cfg!(test) {
    Route::Direct
} else {
    Route::System
});

/// The loopback family, which never goes through a proxy: a model or
/// service on this computer is reached directly whatever the settings say
/// (a proxy in the environment of the terminal that started the app
/// included - see net.rs, which shares this).
const LOOPBACK_NO_PROXY: &str = "localhost,127.0.0.0/8,::1";

/// Total request timeout for whole-body paths, so a hung proxy or endpoint
/// can't hold a request forever. Streamed requests use a per-read idle
/// timeout instead, since a healthy stream can outlive any total cap.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// Max silence between two chunks of a streamed body before giving up -
/// generous enough for a model thinking between tokens, short enough that
/// a dead proxy doesn't hold a request forever.
const STREAM_READ_TIMEOUT: Duration = Duration::from_secs(120);
/// Max time a stream may go without a single event. Keep-alive bytes don't
/// count, so a provider keeping the connection warm after the model stopped
/// can't hold a request forever. Well past the longest thinking a reply needs.
const STREAM_EVENT_TIMEOUT: Duration = if cfg!(test) {
    Duration::from_secs(1)
} else {
    Duration::from_secs(300)
};

/// Sets where requests go. An unparseable proxy URL is rejected here so a
/// typo fails visibly; an empty one follows the system.
pub fn set_route(route: Route) -> Result<(), String> {
    let route = match route {
        Route::Via(u) if u.trim().is_empty() => Route::System,
        Route::Via(u) => {
            let u = u.trim().to_string();
            reqwest::Proxy::all(u.clone()).map_err(|e| format!("invalid proxy URL: {e}"))?;
            Route::Via(u)
        }
        other => other,
    };
    *ROUTE.write().unwrap() = route;
    Ok(())
}

/// Where requests go, as set.
pub fn current_route() -> Route {
    ROUTE.read().unwrap().clone()
}

/// The proxy requests go through now, for requests that build their own
/// client: the one set, or the system's, or None for direct.
pub fn proxy_url() -> Option<String> {
    match ROUTE.read().unwrap().clone() {
        Route::Via(url) => Some(url),
        Route::Direct => None,
        Route::System => system_proxy(),
    }
}

fn builder() -> reqwest::ClientBuilder {
    with_timeouts(reqwest::Client::builder())
}

fn streaming_builder() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .read_timeout(STREAM_READ_TIMEOUT)
}

/// `builder` through the proxy in effect ([`proxy_url`]), or else direct:
/// reqwest's own reading of the environment never decides. It trusts the
/// system's certificates too.
pub(crate) fn route(builder: reqwest::ClientBuilder) -> reqwest::ClientBuilder {
    let builder = crate::trust::trusted(builder);
    match proxy() {
        Some(proxy) => builder.proxy(proxy),
        None => builder.no_proxy(),
    }
}

fn with_proxy(build: impl Fn() -> reqwest::ClientBuilder) -> reqwest::Client {
    route(build()).build().unwrap_or_default()
}

/// The client every whole-body provider request uses. Falls back to a direct
/// (still timed-out) client if the stored proxy fails to build.
pub(crate) fn client() -> reqwest::Client {
    with_proxy(builder)
}

/// The client for SSE-streamed agent requests: no total timeout, only the
/// per-read idle timeout.
pub(crate) fn streaming_client() -> reqwest::Client {
    with_proxy(streaming_builder)
}

/// The configured proxy, for a client that sets up the rest itself. A model
/// on this computer (Ollama, LM Studio) is reached directly, as the app's
/// other requests reach it (net.rs).
pub(crate) fn proxy() -> Option<reqwest::Proxy> {
    proxy_for(&proxy_url()?).ok()
}

/// A proxy for every request to `url`, the loopback family left direct.
pub fn proxy_for(url: &str) -> Result<reqwest::Proxy, String> {
    Ok(reqwest::Proxy::all(url)
        .map_err(|e| e.to_string())?
        .no_proxy(reqwest::NoProxy::from_string(LOOPBACK_NO_PROXY)))
}

pub(crate) fn with_timeouts(builder: reqwest::ClientBuilder) -> reqwest::ClientBuilder {
    builder
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
}

/// A whole-body client for one slow request - an image takes a model a
/// minute or two to make, where the usual cap is for text.
pub(crate) fn long_client(timeout: Duration) -> reqwest::Client {
    let builder = || {
        reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(timeout)
    };
    with_proxy(builder)
}

/// Reassembles `data:` lines from raw SSE chunks, whose boundaries can land
/// mid-character, so bytes are buffered and only complete lines decoded.
#[derive(Default)]
struct SseLineBuffer {
    buf: Vec<u8>,
}

impl SseLineBuffer {
    /// Calls `on_data` with each complete payload; true once one of them
    /// ended the stream (see [`ends_stream`]).
    fn push(&mut self, chunk: &[u8], mut on_data: impl FnMut(&str)) -> bool {
        self.buf.extend_from_slice(chunk);
        while let Some(newline) = self.buf.iter().position(|&b| b == b'\n') {
            let line: Vec<u8> = self.buf.drain(..=newline).collect();
            let line = String::from_utf8_lossy(&line);
            let line = line.trim_end_matches(['\n', '\r']);
            if let Some(data) = line.strip_prefix("data:") {
                let data = data.strip_prefix(' ').unwrap_or(data);
                on_data(data);
                if ends_stream(data) {
                    return true;
                }
            }
        }
        false
    }
}

/// Whether `data` is a stream-ending payload (`[DONE]`, `message_stop`,
/// `response.completed`/`failed`/`incomplete`). A server may keep the
/// connection open past it, so the stream stops here.
fn ends_stream(data: &str) -> bool {
    if data.trim() == "[DONE]" {
        return true;
    }
    // Cheap test before a parse: only these events end a stream.
    if !data.contains("message_stop") && !data.contains("\"response.") {
        return false;
    }
    serde_json::from_str::<serde_json::Value>(data).is_ok_and(|event| {
        matches!(
            event.get("type").and_then(|t| t.as_str()),
            Some("message_stop" | "response.completed" | "response.failed" | "response.incomplete")
        )
    })
}

/// The response when it succeeded; otherwise `"{what} ({status}): {body}"`
/// (the shape [`status_of`] reads), marked with its kind (error_kind).
pub(crate) async fn succeeded(
    res: reqwest::Response,
    what: &str,
) -> Result<reqwest::Response, String> {
    if res.status().is_success() {
        return Ok(res);
    }
    let status = res.status();
    let text = res.text().await.unwrap_or_default();
    let kind = crate::error_kind::from_response(status.as_u16(), &text);
    Err(crate::error_kind::tagged(
        format!("{what} ({status}): {text}"),
        kind,
    ))
}

/// A request that got no answer, marked as a timeout or a network failure.
pub fn unsent(error: reqwest::Error) -> String {
    let kind = crate::error_kind::from_unsent(&error);
    crate::error_kind::tagged(error.to_string(), kind)
}

/// The HTTP status a request's error carries, as [`succeeded`] writes it
/// (`"... ({status}): body"`, the status shown as `400 Bad Request`).
pub fn status_of(error: &str) -> Option<u16> {
    error
        .split_once(" (")
        .and_then(|(_, rest)| rest.get(..3))
        .and_then(|code| code.parse().ok())
}

/// Consumes an SSE body, calling `on_data` with each complete `data:` payload.
/// Returns the error body as Err when the status isn't a success.
pub(crate) async fn read_sse(
    res: reqwest::Response,
    provider_label: &str,
    mut on_data: impl FnMut(&str),
) -> Result<(), String> {
    use futures_util::StreamExt;

    let res = succeeded(res, &format!("{provider_label} request failed")).await?;
    let mut stream = res.bytes_stream();
    let mut lines = SseLineBuffer::default();
    let mut last_event = std::time::Instant::now();
    loop {
        let left = STREAM_EVENT_TIMEOUT.saturating_sub(last_event.elapsed());
        let Ok(next) = tokio::time::timeout(left, stream.next()).await else {
            return Err(crate::error_kind::tagged(
                format!(
                    "{provider_label} stopped responding: nothing came for {} minutes",
                    STREAM_EVENT_TIMEOUT.as_secs() / 60
                ),
                Some(crate::error_kind::ErrorKind::Timeout),
            ));
        };
        let Some(chunk) = next else {
            return Ok(());
        };
        let chunk = chunk.map_err(|e| {
            let kind = crate::error_kind::from_unsent(&e);
            crate::error_kind::tagged(format!("{provider_label} stream failed: {e}"), kind)
        })?;
        let mut events = false;
        let ended = lines.push(&chunk, |data| {
            events = true;
            on_data(data);
        });
        if events {
            last_event = std::time::Instant::now();
        }
        if ended {
            return Ok(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn collect(buffer: &mut SseLineBuffer, chunk: &[u8]) -> Vec<String> {
        let mut out = Vec::new();
        buffer.push(chunk, |data| out.push(data.to_string()));
        out
    }

    #[test]
    fn the_events_that_end_a_stream_are_known() {
        assert!(ends_stream("[DONE]"));
        assert!(ends_stream(r#"{"type":"message_stop"}"#));
        assert!(ends_stream(
            r#"{"type":"response.completed","response":{}}"#
        ));
        assert!(ends_stream(r#"{"type":"response.incomplete"}"#));
        assert!(!ends_stream(
            r#"{"type":"response.output_text.delta","delta":"message_stop"}"#
        ));
        assert!(!ends_stream(r#"{"type":"content_block_delta"}"#));
    }

    /// A server that writes `body` and then keeps the connection open,
    /// sending only keep-alive comments: what a stream that has ended, or
    /// a model that has stopped, looks like from here.
    fn lingering_server(body: &'static str) -> String {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut request = [0u8; 4096];
            let _ = socket.read(&mut request);
            let head = "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\n\r\n";
            let _ = socket.write_all(format!("{head}{body}").as_bytes());
            for _ in 0..50 {
                std::thread::sleep(Duration::from_millis(100));
                if socket.write_all(b": keep-alive\n\n").is_err() {
                    break;
                }
            }
        });
        format!("http://{addr}/")
    }

    #[test]
    fn a_stream_ends_at_its_last_event_though_the_connection_stays_open() {
        let url = lingering_server(
            "data: {\"type\":\"response.output_text.delta\",\"delta\":\"Hi\"}\n\ndata: {\"type\":\"response.completed\",\"response\":{}}\n\n",
        );
        let started = std::time::Instant::now();
        let mut seen = Vec::new();
        let result = crate::block_on(async {
            let res = reqwest::get(&url).await.unwrap();
            read_sse(res, "Test", |data| seen.push(data.to_string())).await
        });
        assert!(result.is_ok(), "{result:?}");
        assert_eq!(seen.len(), 2);
        assert!(
            started.elapsed() < Duration::from_secs(2),
            "{:?}",
            started.elapsed()
        );
    }

    #[test]
    fn a_stream_that_sends_only_keep_alives_gives_up() {
        let url = lingering_server("data: {\"type\":\"response.created\"}\n\n");
        let result = crate::block_on(async {
            let res = reqwest::get(&url).await.unwrap();
            read_sse(res, "Test", |_| {}).await
        });
        assert!(result.unwrap_err().contains("stopped responding"));
    }

    #[test]
    fn emits_each_data_line_and_ignores_other_fields() {
        let mut buffer = SseLineBuffer::default();
        let got = collect(
            &mut buffer,
            b"event: message\ndata: {\"a\":1}\n\ndata:{\"b\":2}\n",
        );
        assert_eq!(got, vec!["{\"a\":1}", "{\"b\":2}"]);
    }

    #[test]
    fn reassembles_lines_split_across_chunks() {
        let mut buffer = SseLineBuffer::default();
        assert!(collect(&mut buffer, b"data: {\"te").is_empty());
        assert_eq!(
            collect(&mut buffer, b"xt\":\"hi\"}\n"),
            vec!["{\"text\":\"hi\"}"]
        );
    }

    #[test]
    fn handles_chunk_boundary_inside_multibyte_char() {
        let payload = "data: {\"text\":\"中文\"}\n".as_bytes();
        // Split inside 中's three-byte encoding.
        let split = payload.iter().position(|&b| b > 0x7f).unwrap() + 1;
        let mut buffer = SseLineBuffer::default();
        assert!(collect(&mut buffer, &payload[..split]).is_empty());
        assert_eq!(
            collect(&mut buffer, &payload[split..]),
            vec!["{\"text\":\"中文\"}"]
        );
    }

    #[test]
    fn strips_crlf_line_endings() {
        let mut buffer = SseLineBuffer::default();
        assert_eq!(collect(&mut buffer, b"data: [DONE]\r\n"), vec!["[DONE]"]);
    }
}
