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
use crate::ai::doc_blocks::edit::{locate, run_units, unit_texts, Bare, Unit};
use crate::ai::doc_blocks::sentences::parse_unit_id;
use crate::ai::doc_blocks::Document;
use crate::ai::json_stream::{JsonStream, Pat, Piece};
use crate::ai::tools;

/// Where a placed draft's text goes.
enum Placed {
    /// Whole new text (`EditText`).
    Text,
    /// By units: the run's units, and each op's range once its id came.
    Units {
        units: Vec<Unit>,
        ops: HashMap<usize, Range<usize>>,
        /// An item naming one sentence by `block` with its `text`: op 0.
        named: Option<Range<usize>>,
    },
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
    /// A sentence's id as far as it has come, by its place in the list.
    ids: HashMap<usize, String>,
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
            } else if field("last_block") {
                self.last_block
                    .get_or_insert_default()
                    .push_str(&piece.text);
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
            if self.placed.is_none() && self.action_done {
                if let Some(place) = self.place(document, call_id) {
                    out.push(place);
                }
            }
            let op = match &mut self.placed {
                Some(Placed::Text) => {
                    if let Some(piece) = text {
                        out.push(StreamEvent::EditText {
                            call_id: call_id.into(),
                            delta: piece.text.clone(),
                            done: piece.done,
                        });
                    }
                    None
                }
                Some(Placed::Units { units, ops, named }) => {
                    if piece.at(&SENTENCE_ID) {
                        let i = item_index(&piece);
                        let id = self.ids.entry(i).or_default();
                        id.push_str(&piece.text);
                        let range = piece
                            .done
                            .then(|| {
                                locate(document, units, &std::mem::take(id), Bare::FirstUnit).ok()
                            })
                            .flatten();
                        range.map(|range| {
                            ops.insert(i, range.clone());
                            (i, range, String::new(), false)
                        })
                    } else if piece.at(&SENTENCE_TEXT) {
                        let i = item_index(&piece);
                        ops.get(&i)
                            .map(|r| (i, r.clone(), piece.text.clone(), piece.done))
                    } else {
                        text.zip(named.clone())
                            .map(|(p, r)| (0, r, p.text.clone(), p.done))
                    }
                }
                None => None,
            };
            if let Some((index, range, delta, done)) = op {
                out.push(StreamEvent::EditOp {
                    call_id: call_id.into(),
                    index: index as u32,
                    from: range.start as u32,
                    to: range.end as u32,
                    delta,
                    done,
                });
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
            Some(match action.as_str() {
                "insert_after" => b.end..b.end,
                "insert_before" => a.start..a.start,
                _ => a.start..b.end,
            })
        };
        let texts = unit_texts(document, &units);
        self.placed = Some(Placed::Units {
            units,
            ops: HashMap::new(),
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

#[cfg(test)]
#[path = "drafts_tests.rs"]
mod tests;
