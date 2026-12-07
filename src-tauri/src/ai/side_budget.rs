//! What the side requests - a title, the next message, the memory pass, a
//! completion - send of their input, from one table both sides read
//! (src/panels/ai/side-requests.json): the frontend never sends more than a part's
//! listed most, and the backend cuts each part to what the model's window
//! leaves room for.
//!
//! A side request is sent alone, with short instructions and a short answer:
//! its input may take half the window. Each character is counted as a token,
//! as a CJK character nearly is (English runs four to one), so the input fits
//! whatever the script.

use crate::ai::agent::room::UNKNOWN_WINDOW;
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::LazyLock;

/// Of the window, the input's share.
const INPUT_SHARE: u64 = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Side {
    Title,
    NextMessage,
    Memory,
    Completion,
}

#[derive(Deserialize)]
struct Listed {
    /// How many of the user's messages are sent, newest last.
    messages: usize,
    /// Each part's most, in characters; `message` is each message's.
    chars: HashMap<String, usize>,
}

static TABLE: LazyLock<HashMap<Side, Listed>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../src/panels/ai/side-requests.json"))
        .expect("side-requests.json")
});

/// One side request's room: each part's most, cut to fit the window.
#[derive(Clone, Copy, Debug)]
pub(crate) struct SideBudget {
    side: Side,
    /// What of each listed most fits, at most 1.
    scale: f64,
}

impl SideBudget {
    /// For a model whose window is `tokens`.
    pub(crate) fn of_window(side: Side, tokens: u64) -> SideBudget {
        let listed = &TABLE[&side];
        let total: usize = listed
            .chars
            .iter()
            .map(|(part, most)| {
                most * if part == "message" {
                    listed.messages
                } else {
                    1
                }
            })
            .sum();
        let room = (tokens / INPUT_SHARE) as f64;
        SideBudget {
            side,
            scale: (room / total.max(1) as f64).min(1.0),
        }
    }

    /// For a model the capability table doesn't list.
    #[cfg(test)]
    pub(crate) fn least(side: Side) -> SideBudget {
        SideBudget::of_window(side, UNKNOWN_WINDOW)
    }

    /// For `provider`'s `model` (else its default), as the capability table
    /// lists its window.
    pub(crate) fn for_model(
        app: &tauri::AppHandle,
        side: Side,
        provider: &str,
        model: Option<&str>,
    ) -> SideBudget {
        let model = model
            .filter(|m| !m.is_empty())
            .or_else(|| crate::ai::catalog::find(provider).and_then(|e| e.agent_default_model));
        let profile = crate::ai::route::profile_of(app, provider);
        let window = model
            .and_then(|m| aicompat::capabilities::context_window(&profile, m))
            .unwrap_or(UNKNOWN_WINDOW);
        SideBudget::of_window(side, window)
    }

    /// The most of `part`, in characters.
    pub(crate) fn chars(&self, part: &str) -> usize {
        let most = TABLE[&self.side]
            .chars
            .get(part)
            .copied()
            .unwrap_or_else(|| {
                debug_assert!(false, "no {part} in side-requests.json");
                0
            });
        (most as f64 * self.scale) as usize
    }

    /// How many of the user's messages are sent.
    pub(crate) fn messages(&self) -> usize {
        TABLE[&self.side].messages
    }
}

/// The last `most` characters of `text`.
pub(crate) fn tail(text: &str, most: usize) -> &str {
    let count = text.chars().count();
    match text.char_indices().nth(count.saturating_sub(most)) {
        Some((at, _)) if count > most => &text[at..],
        _ => text,
    }
}

/// The first `most` characters of `text`.
pub(crate) fn head(text: &str, most: usize) -> &str {
    match text.char_indices().nth(most) {
        Some((at, _)) => &text[..at],
        None => text,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_side_and_part_the_backend_reads_is_listed() {
        for side in [
            Side::Title,
            Side::NextMessage,
            Side::Memory,
            Side::Completion,
        ] {
            assert!(TABLE.contains_key(&side), "{side:?}");
        }
        let budget = |side| SideBudget::of_window(side, UNKNOWN_WINDOW);
        assert!(budget(Side::Title).chars("excerpt") > 0);
        assert!(budget(Side::NextMessage).chars("reply") > 0);
        assert!(budget(Side::Memory).chars("entry") > 0);
        assert!(budget(Side::Completion).chars("after") > 0);
    }

    #[test]
    fn a_window_with_room_sends_each_part_whole() {
        // The least window the table assumes leaves every listed most.
        let memory = SideBudget::of_window(Side::Memory, UNKNOWN_WINDOW);
        assert_eq!(memory.chars("message"), 1500);
        assert_eq!(memory.messages(), 6);
        let title = SideBudget::of_window(Side::Title, 1_000_000);
        assert_eq!(title.chars("excerpt"), 4000);
    }

    #[test]
    fn a_small_window_cuts_every_part_alike_to_fit() {
        // A local model with 4k tokens: the input stays within half of it.
        let memory = SideBudget::of_window(Side::Memory, 4096);
        let sent = memory.chars("message") * memory.messages()
            + memory.chars("reply")
            + memory.chars("entry");
        assert!(sent <= 2048, "{sent}");
        assert!(memory.chars("message") > 0);
        let completion = SideBudget::of_window(Side::Completion, 2048);
        assert!(completion.chars("before") + completion.chars("after") <= 1024);
        assert!(completion.chars("before") > completion.chars("after"));
    }

    #[test]
    fn cuts_keep_whole_characters() {
        assert_eq!(tail("前后左右", 2), "左右");
        assert_eq!(tail("ab", 5), "ab");
        assert_eq!(head("前后左右", 3), "前后左");
        assert_eq!(head("ab", 5), "ab");
    }
}
