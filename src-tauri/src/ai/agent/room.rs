//! The room a request has, from its model's context window in the bundled
//! model list: what of it the document shown whole may take, and what the
//! replayed conversation may.

/// The budgets' unit: a character, CJK as 3 (`project::char_units`). Either
/// way about a quarter of a token: English runs near four characters a
/// token, a CJK character near three quarters of one.
pub(crate) const UNITS_PER_TOKEN: u64 = 4;

/// The window assumed for a model the list doesn't have (a custom endpoint,
/// a local server, a router's): the least current chat models read.
pub(crate) const UNKNOWN_WINDOW: u64 = 32_768;

/// Of the window, the document shown whole takes up to a quarter and the
/// conversation before it up to a half; the last quarter is the system
/// prompt, the tools and the answer.
const DOCUMENT_SHARE: u64 = 4;
const HISTORY_SHARE: u64 = 2;

/// Past these, a request costs more and answers slower without reading
/// better, however large the window: the document is read on through the
/// tools, the oldest exchanges are dropped.
pub(crate) const DOCUMENT_MOST: usize = 120_000;
pub(crate) const HISTORY_MOST: usize = 150_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Room {
    /// Units of document shown whole.
    pub document: usize,
    /// Units of conversation replayed.
    pub history: usize,
}

impl Room {
    /// For a window of `tokens`.
    pub(crate) fn of_window(tokens: u64) -> Room {
        let units = |share: u64, most: usize| {
            usize::try_from(tokens / share * UNITS_PER_TOKEN)
                .unwrap_or(usize::MAX)
                .min(most)
        };
        Room {
            document: units(DOCUMENT_SHARE, DOCUMENT_MOST),
            history: units(HISTORY_SHARE, HISTORY_MOST),
        }
    }

    /// For a model the list doesn't have: the room every model has.
    pub(crate) fn least() -> Room {
        Room::of_window(UNKNOWN_WINDOW)
    }

    /// For `model` as the capability row `profile` lists it.
    pub(crate) fn for_model(profile: &str, model: Option<&str>) -> Room {
        model
            .and_then(|model| aicompat::capabilities::context_window(profile, model))
            .map_or_else(Room::least, Room::of_window)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_room_follows_the_models_window_up_to_what_pays() {
        // A small local model: a document of 2k tokens whole, 4k of history.
        assert_eq!(
            Room::of_window(8_192),
            Room {
                document: 8_192,
                history: 16_384
            }
        );
        // 128k and more: as much as pays.
        for window in [128_000, 1_000_000] {
            assert_eq!(
                Room::of_window(window),
                Room {
                    document: DOCUMENT_MOST,
                    history: HISTORY_MOST
                }
            );
        }
        assert_eq!(Room::least(), Room::of_window(UNKNOWN_WINDOW));
    }

    #[test]
    fn the_window_comes_from_the_model_list() {
        let listed = aicompat::capabilities::context_window("mistral", "mistral-large-latest")
            .expect("listed with its window");
        assert_eq!(
            Room::for_model("mistral", Some("mistral-large-latest")),
            Room::of_window(listed)
        );
        assert_eq!(Room::for_model("custom", Some("llama-9")), Room::least());
        assert_eq!(Room::for_model("anthropic", None), Room::least());
    }
}
