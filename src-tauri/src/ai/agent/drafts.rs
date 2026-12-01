//! A propose_edit item as it streams, told to the window as the edit it is:
//! where it goes (its run's text and, for an edit by sentences, the run's
//! units), then its new text as it arrives - for an edit by sentences, each
//! changed sentence with the units it replaces. The stream states its own
//! position: a sentence's id comes before its text, so the window never has
//! to guess which original a half-written sentence rewrites.

use std::collections::HashMap;
use std::ops::Range;
use std::sync::Mutex;

use super::{ProviderEvent, StreamEvent};
use crate::ai::doc_blocks::compose::{compose, named_op, Op};
use crate::ai::doc_blocks::edit::{locate, run_units, unit_texts, Bare, Unit};
use crate::ai::doc_blocks::sentences::parse_unit_id;
use crate::ai::doc_blocks::Document;
use crate::ai::json_stream::{JsonStream, Pat, Piece};
use crate::ai::tools;

/// Where a placed draft's text goes.
enum Placed {
    /// Whole new text (`EditText`).
    Text,
    /// By units: the run's units, and each item's range once its id came.
    Units {
        units: Vec<Unit>,
        ranges: HashMap<usize, Range<usize>>,
        /// An item naming one sentence by `block` with its `text` (op 0):
        /// the units its ids name, and where its text shows.
        named: Option<(Range<usize>, Range<usize>)>,
    },
}

/// One item of `sentences`, or for an item named by `block` its `text`, as
/// far as it has come - whether or not the draft is placed yet, as a model
/// may write `sentences` before `block`.
#[derive(Default)]
struct Item {
    id: String,
    id_done: bool,
    text: String,
    done: bool,
}

#[derive(Default)]
struct Draft {
    json: JsonStream,
    action: Option<String>,
    action_done: bool,
    block: Option<String>,
    last_block: Option<String>,
    anchor: Option<String>,
    anchor_done: bool,
    block_done: bool,
    last_block_done: bool,
    /// The items by their place in the list.
    items: HashMap<usize, Item>,
    /// Its text or sentences have begun (both come after its ids): the run
    /// is known, and how it is told.
    later: bool,
    sentences: bool,
    text_started: bool,
    placed: Option<Placed>,
    done: bool,
}

/// The propose_edit items streaming in a step, by call id.
pub(crate) struct DraftStream<'a> {
    document: &'a Document,
    calls: Mutex<HashMap<String, Draft>>,
}

impl<'a> DraftStream<'a> {
    pub(crate) fn new(document: &'a Document) -> Self {
        Self {
            document,
            calls: Mutex::default(),
        }
    }

    /// Watches `event` (an item's call, as ListStream splits them) and sends
    /// what it tells of an edit; the event itself goes on to `next`.
    pub(crate) fn feed(
        &self,
        event: ProviderEvent<'_>,
        send: &dyn Fn(StreamEvent),
        next: &dyn Fn(ProviderEvent<'_>),
    ) {
        match &event {
            ProviderEvent::ToolStart { call_id, name }
                if *name == tools::PROPOSE_EDIT_TOOL_NAME =>
            {
                let mut calls = self.calls.lock().unwrap_or_else(|e| e.into_inner());
                calls.insert(call_id.to_string(), Draft::default());
            }
            ProviderEvent::ToolArgs { call_id, delta } => {
                let mut calls = self.calls.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(draft) = calls.get_mut(*call_id) {
                    for out in draft.feed(self.document, call_id, delta) {
                        send(out);
                    }
                }
            }
            _ => {}
        }
        next(event);
    }
}

const SENTENCE_ID: [Pat; 3] = [Pat::Key("sentences"), Pat::Item, Pat::Key("id")];
const SENTENCE_TEXT: [Pat; 3] = [Pat::Key("sentences"), Pat::Item, Pat::Key("text")];

fn item_index(piece: &Piece) -> usize {
    match piece.path.get(1) {
        Some(crate::ai::json_stream::Step::Index(i)) => *i,
        _ => 0,
    }
}

impl Draft {
    fn feed(&mut self, document: &Document, call_id: &str, delta: &str) -> Vec<StreamEvent> {
        let mut out = Vec::new();
        for piece in self.json.push(delta) {
            let field = |key: &str| piece.at(&[Pat::Key(key)]);
            let mut text = None;
            if field("action") {
                self.action.get_or_insert_default().push_str(&piece.text);
                self.action_done = piece.done;
            } else if field("block") {
                self.block.get_or_insert_default().push_str(&piece.text);
                self.block_done = piece.done;
            } else if field("last_block") {
                self.last_block
                    .get_or_insert_default()
                    .push_str(&piece.text);
                self.last_block_done = piece.done;
            } else if field("anchor") {
                self.anchor.get_or_insert_default().push_str(&piece.text);
                self.anchor_done = piece.done;
            } else if field("text") {
                self.later = true;
                self.text_started = true;
                text = Some(&piece);
            } else if piece.at(&SENTENCE_ID) || piece.at(&SENTENCE_TEXT) || field("sentences") {
                // (A list sent as JSON text is laid out once it is whole.)
                self.later = true;
                self.sentences = true;
            }
            let item = if piece.at(&SENTENCE_ID) {
                let i = item_index(&piece);
                let item = self.items.entry(i).or_default();
                item.id.push_str(&piece.text);
                item.id_done = piece.done;
                Some((i, piece.done.then(String::new)))
            } else if piece.at(&SENTENCE_TEXT) || (text.is_some() && self.block.is_some()) {
                let i = if text.is_some() {
                    0
                } else {
                    item_index(&piece)
                };
                let item = self.items.entry(i).or_default();
                item.text.push_str(&piece.text);
                item.done = piece.done;
                Some((i, Some(piece.text.clone())))
            } else {
                None
            };
            if self.placed.is_none() && self.action_done {
                if let Some(place) = self.place(document, call_id) {
                    out.push(place);
                    if matches!(self.placed, Some(Placed::Units { .. })) {
                        // What came before the draft was placed, this piece too.
                        let mut came: Vec<usize> = self.items.keys().copied().collect();
                        came.sort_unstable();
                        for i in came {
                            out.extend(self.op(document, call_id, i, None));
                        }
                        continue;
                    }
                }
            }
            if let (Some(Placed::Text), Some(piece)) = (&self.placed, text) {
                out.push(StreamEvent::EditText {
                    call_id: call_id.into(),
                    delta: piece.text.clone(),
                    done: piece.done,
                });
            } else if let Some((i, Some(delta))) = item {
                out.extend(self.op(document, call_id, i, Some(delta)));
            }
        }
        // One with no text at all (a delete) is placed once it is all in.
        if self.placed.is_none() && self.action_done && self.json.finished() {
            self.later = true;
            out.extend(self.place(document, call_id));
        }
        if self.placed.is_some() && !self.done && self.json.finished() {
            self.done = true;
            out.push(StreamEvent::EditDone {
                call_id: call_id.into(),
            });
        }
        out
    }

    /// The draft placed, once what it names is known: its run, or for
    /// words without a block, those words and the start of the text.
    fn place(&mut self, document: &Document, call_id: &str) -> Option<StreamEvent> {
        let action = self.action.clone()?;
        let named_whole = self.block_done && (self.last_block.is_none() || self.last_block_done);
        if (self.block.is_some() && !named_whole) || (self.block.is_none() && self.sentences) {
            return None;
        }
        let Some(block) = self.block.clone() else {
            // An edit of undecided text: placed by its quote once its text
            // begins; one that needs no anchor, as soon as the text does.
            let anchored = tools::needs_anchor(&action);
            if !(self.text_started || action == "delete") || (anchored && !self.anchor_done) {
                return None;
            }
            self.placed = Some(Placed::Text);
            return Some(StreamEvent::EditPlace {
                call_id: call_id.into(),
                action,
                block: None,
                last_block: None,
                anchor: self.anchor.clone(),
                units: None,
            });
        };
        if !self.later {
            return None;
        }
        let (first, first_n) = parse_unit_id(&block);
        let (last, last_n) = match &self.last_block {
            Some(l) => parse_unit_id(l),
            None => (first, first_n),
        };
        let run = document.run(first, Some(last))?;
        let anchor = document.run_text(run).to_string();
        let ids = |document: &Document| {
            (
                document.blocks[run.0].id.clone(),
                (run.1 > run.0).then(|| document.blocks[run.1].id.clone()),
            )
        };
        let (block_id, last_id) = ids(document);
        if !self.sentences && first_n.is_none() && last_n.is_none() {
            self.placed = Some(Placed::Text);
            return Some(StreamEvent::EditPlace {
                call_id: call_id.into(),
                action,
                block: Some(block_id),
                last_block: last_id,
                anchor: Some(anchor),
                units: None,
            });
        }
        let units = run_units(document, run);
        let named = if self.sentences {
            None
        } else {
            let a = locate(document, &units, &block, Bare::Block).ok()?;
            let b = match &self.last_block {
                Some(l) => locate(document, &units, l, Bare::Block).ok()?,
                None => a.clone(),
            };
            let shown = match action.as_str() {
                "insert_after" => b.end..b.end,
                "insert_before" => a.start..a.start,
                _ => a.start..b.end,
            };
            Some((a.start..b.end, shown))
        };
        let texts = unit_texts(document, &units);
        self.placed = Some(Placed::Units {
            units,
            ranges: HashMap::new(),
            named,
        });
        Some(StreamEvent::EditPlace {
            call_id: call_id.into(),
            // Laid out and decided by its units, as its resolved call is.
            action: "replace".into(),
            block: Some(block_id),
            last_block: last_id,
            anchor: Some(anchor),
            units: Some(texts),
        })
    }
}

impl Draft {
    /// Item `i` as an op of a draft placed by units: once its place is known,
    /// `delta` more of its text (None: all it has so far), and the hunks
    /// when that completes it.
    fn op(
        &mut self,
        document: &Document,
        call_id: &str,
        i: usize,
        delta: Option<String>,
    ) -> Vec<StreamEvent> {
        let Some(Placed::Units {
            units,
            ranges,
            named,
        }) = &mut self.placed
        else {
            return Vec::new();
        };
        let Some(item) = self.items.get(&i) else {
            return Vec::new();
        };
        let range = match named {
            Some((_, shown)) => shown.clone(),
            None => match ranges.get(&i) {
                Some(range) => range.clone(),
                None if item.id_done => {
                    let Ok(range) = locate(document, units, &item.id, Bare::FirstUnit) else {
                        return Vec::new();
                    };
                    ranges.insert(i, range.clone());
                    // Its place is news: all its text so far goes with it.
                    return self.op(document, call_id, i, None);
                }
                None => return Vec::new(),
            },
        };
        let completes = item.done;
        let mut out = vec![StreamEvent::EditOp {
            call_id: call_id.into(),
            index: i as u32,
            from: range.start as u32,
            to: range.end as u32,
            delta: delta.unwrap_or_else(|| item.text.clone()),
            done: item.done,
        }];
        if completes {
            out.extend(self.hunks(document, call_id));
        }
        out
    }

    /// The run with every op that has all its text made, composed as the
    /// finished call will be (`doc_blocks::compose`): what the window shows
    /// for it and what a stop keeps. None while that isn't a valid edit.
    fn hunks(&self, document: &Document, call_id: &str) -> Option<StreamEvent> {
        let Some(Placed::Units {
            units,
            ranges,
            named,
        }) = &self.placed
        else {
            return None;
        };
        let action = self.action.as_deref().unwrap_or("");
        let made: Result<Vec<Op>, String> = self
            .items
            .iter()
            .filter(|(_, item)| item.done)
            .filter_map(|(i, item)| match named {
                Some((range, _)) => {
                    Some(named_op(document, units, action, range.clone(), &item.text))
                }
                None => ranges.get(i).map(|range| {
                    Ok(Op {
                        range: range.clone(),
                        text: item.text.clone(),
                    })
                }),
            })
            .collect();
        let hunks = compose(document, units, made.ok()?).ok()?;
        Some(StreamEvent::EditHunks {
            call_id: call_id.into(),
            hunks,
        })
    }
}

#[cfg(test)]
#[path = "drafts_tests.rs"]
mod tests;
