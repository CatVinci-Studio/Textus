//! What a server turned down, learned by trying: a request refused as made
//! is sent once more without one feature, and when that one goes through,
//! the feature is what the server refused - remembered for the session, by
//! the server (`AgentProvider::server`), never by the capability row it is
//! read by: a custom endpoint that behaves like a catalog provider is
//! still another server.
//! Decided by the outcome of the second request, never by reading the
//! error's words.

use super::*;

/// A part of a request a server may not take.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Feature {
    /// Thinking parameters (effort, switch, budget).
    Thinking,
    /// `stream: true`.
    Streaming,
    /// Tool definitions.
    Tools,
}

type Learned = HashSet<(String, String, Feature)>;

fn learned() -> &'static Mutex<Learned> {
    static LEARNED: OnceLock<Mutex<Learned>> = OnceLock::new();
    LEARNED.get_or_init(Default::default)
}

/// Whether `model` on `server` refused `feature` earlier this session.
pub fn refused(server: &str, model: &str, feature: Feature) -> bool {
    learned()
        .lock()
        .map(|set| set.contains(&(server.to_string(), model.to_string(), feature)))
        .unwrap_or(false)
}

pub fn remember_refusal(server: &str, model: &str, feature: Feature) {
    if let Ok(mut set) = learned().lock() {
        set.insert((server.to_string(), model.to_string(), feature));
    }
}

/// Whether a failed request was refused as it was made: a 4xx not marked
/// with a kind (error_kind). A key, a rate, a balance, a context too long or a
/// model not found is something else, and a smaller request would not get
/// past it.
pub fn refused_as_made(error: &str) -> bool {
    matches!(crate::http::status_of(error), Some(400..=499))
        && crate::error_kind::of(error).is_none()
}

/// Runs `attempt` with nothing dropped; while the request is refused as
/// made, drops the next of `droppable` (in order, each kept dropped) and
/// runs it again. When a run goes through after a drop, the feature dropped
/// last is the one the server refused, and is remembered. `attempt` is told
/// what is dropped so far.
pub async fn with_fallback<T, F, Fut>(
    server: &str,
    model: &str,
    droppable: &[Feature],
    mut attempt: F,
) -> Result<T, String>
where
    F: FnMut(Vec<Feature>) -> Fut,
    Fut: std::future::Future<Output = Result<T, String>>,
{
    let mut dropped = Vec::new();
    loop {
        match attempt(dropped.clone()).await {
            Ok(result) => {
                if let Some(&feature) = dropped.last() {
                    remember_refusal(server, model, feature);
                }
                return Ok(result);
            }
            Err(error) if refused_as_made(&error) && dropped.len() < droppable.len() => {
                dropped.push(droppable[dropped.len()]);
            }
            Err(error) => return Err(error),
        }
    }
}
