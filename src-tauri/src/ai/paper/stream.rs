//! What the stages' streams show on the card as they come: the tail of the
//! thinking - a few times a second at most, since tokens come far faster
//! than a card needs to redraw. Tool calls' arguments are read with
//! `ai::json_stream`.

use super::PaperEvent;
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// When a watcher last sent, so it sends at most once every so often.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct LastSent(Option<Instant>);

impl LastSent {
    /// Whether a send now would come at least `every` after the last.
    pub(crate) fn due(&self, every: Duration) -> bool {
        self.0.is_none_or(|at| at.elapsed() >= every)
    }

    /// A send is made now.
    pub(crate) fn now(&mut self) {
        self.0 = Some(Instant::now());
    }
}

/// How much of the planner's stream a Thinking event carries: its tail.
const THINKING_TAIL: usize = 160;
/// The least time between two Thinking events.
const THINKING_EVERY: Duration = Duration::from_millis(250);

/// Gathers a stream's fragments and sends their tail as Thinking.
pub(crate) struct ThinkingTail<'a> {
    send: &'a (dyn Fn(PaperEvent) + Sync),
    state: Mutex<(String, LastSent)>,
}

impl<'a> ThinkingTail<'a> {
    pub(crate) fn new(send: &'a (dyn Fn(PaperEvent) + Sync)) -> Self {
        Self {
            send,
            state: Mutex::default(),
        }
    }

    pub(crate) fn push(&self, fragment: &str) {
        let text = {
            let mut state = self.state.lock().unwrap();
            let (text, last) = &mut *state;
            text.push_str(fragment);
            // Keep the buffer bounded: only its tail is ever sent.
            if text.len() > THINKING_TAIL * 8 {
                *text = tail(text, THINKING_TAIL * 2).to_string();
            }
            if !last.due(THINKING_EVERY) {
                return;
            }
            last.now();
            tail(text, THINKING_TAIL).to_string()
        };
        let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
        if !text.is_empty() {
            (self.send)(PaperEvent::Thinking { text });
        }
    }
}

/// The last `chars` characters of `text`.
pub(crate) fn tail(text: &str, chars: usize) -> &str {
    let skip = text.chars().count().saturating_sub(chars);
    text.char_indices()
        .nth(skip)
        .map_or(text, |(i, _)| &text[i..])
}
