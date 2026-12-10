//! A propose_edit item resolved against the document: what its ids name,
//! and for an edit by sentences, exactly which units change into what.
//!
//! An item names its place by ids only: a block (`k3f9`), a sentence of one
//! (`k3f9.2`), or a run from `block` to `last_block`. A rewrite of prose
//! sends only the sentences it changes (`sentences`: `{id, text}` each, in
//! order); every other unit of the run stays as it was, byte for byte. Such
//! an edit leaves here as a replace of the run with its `hunks` - the units,
//! same or changed - so the frontend lays it out and decides it sentence by
//! sentence without guessing what changed. Whole new text for a run (`text`,
//! the fallback for a translation, a restructure, or a model that doesn't
//! send sentences) is compared once, when finished, by the frontend.

use super::compose::{compose, has_marker, hunks_text, named_op, Op, MARKER_IN_TEXT};
use super::sentences::{parse_unit_id, unit_spans};
use super::{is_picture, keep_pictures, Document, PICTURES_IN_RUN_KEY, PICTURES_KEPT_KEY};
use serde::Serialize;
use serde_json::{json, Map, Value};

/// The key a resolved edit by sentences carries its units under. Not the
/// model's to write; left out of what the model is shown again.
pub const HUNKS_KEY: &str = "hunks";

/// The key a resolved edit by sentences carries its run's units under, as
/// its streaming changes named them. Not the model's either.
pub const UNITS_KEY: &str = "units";

/// One stretch of a run as an edit by sentences leaves it: the frontend's
/// `SentenceHunk` (src/panels/ai/revision/sentence-diff.ts). Joined, the `same`
/// and `before` texts are the run; the `same` and `after` texts its new text.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Hunk {
    Same {
        text: String,
    },
    Change {
        before: String,
        after: String,
        /// A change of more than one unit: those units, as they make up
        /// `before`, for the frontend to find each where it stands. The
        /// sentences are this backend's (sentences.rs), never cut again.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        parts: Vec<String>,
    },
}

/// One unit of a run: its block (index in the document), its ordinal in
/// that block (1-based), and its span in the document's text. A block's
/// last unit runs on through the blank line after it, so the units of a
/// run, joined, are the run's text.
#[derive(Debug, Clone, PartialEq)]
pub struct Unit {
    pub block: usize,
    pub n: usize,
    pub start: usize,
    pub end: usize,
    pub last_in_block: bool,
}

/// The units of the run of blocks `first..=last`.
pub fn run_units(document: &Document, (first, last): (usize, usize)) -> Vec<Unit> {
    let mut units = Vec::new();
    for b in first..=last {
        let block = &document.blocks[b];
        let spans = unit_spans(document.block_text(block), &block.kind);
        let count = spans.len();
        for (i, (s, e)) in spans.into_iter().enumerate() {
            let last_in_block = i + 1 == count;
            let end = if last_in_block && b < last {
                document.blocks[b + 1].start
            } else {
                block.start + e
            };
            units.push(Unit {
                block: b,
                n: i + 1,
                start: block.start + s,
                end,
                last_in_block,
            });
        }
    }
    units
}

/// The units' texts, as the frontend lays out a streaming edit by them.
pub fn unit_texts(document: &Document, units: &[Unit]) -> Vec<String> {
    units
        .iter()
        .map(|u| document.text[u.start..u.end].to_string())
        .collect()
}

/// Told when a model quotes words inside a block instead of naming them.
pub const QUOTE_IN_BLOCK: &str = "Not proposed: name what changes by its id, not by quoting it - a sentence by the id shown before it (`k3f9.2`; a block's first sentence is the block's own id), a block by its id. To change words inside a sentence, send that sentence's id with the whole sentence as it should read.";

/// An id to an index into `units`: the block's first unit for a block id
/// (`whole`: its whole span instead), or the unit it names.
pub fn locate(
    document: &Document,
    units: &[Unit],
    id: &str,
    bare: Bare,
) -> Result<std::ops::Range<usize>, String> {
    let (block, n) = parse_unit_id(id);
    let in_block: Vec<usize> = units
        .iter()
        .enumerate()
        .filter(|(_, u)| document.blocks[u.block].id == block)
        .map(|(i, _)| i)
        .collect();
    let (Some(&first), Some(&last)) = (in_block.first(), in_block.last()) else {
        return Err(format!("Not proposed: `{id}` names no block of the passage the edit is in - the document changed since you saw it, the id is mistyped, or it is outside `block`..`last_block`. Use ids the document shows now."));
    };
    match (n, bare) {
        (None, Bare::Block) => Ok(first..last + 1),
        (None, Bare::FirstUnit) => Ok(first..first + 1),
        (Some(n), _) => match n {
            n if n <= in_block.len() => Ok(first + n - 1..first + n),
            _ => Err(format!(
                "Not proposed: block `{block}` has {} sentence(s), so `{id}` names none. Use the ids the document shows before its sentences.",
                in_block.len()
            )),
        },
    }
}

/// What a block's own id names: as a run's end (`block`, `last_block`) the
/// whole block; in `sentences` the unit it is shown before - its first
/// sentence, which for any other block is the block.
#[derive(Clone, Copy)]
pub enum Bare {
    Block,
    FirstUnit,
}

/// The ops an item names: its `sentences`, or its own text at a sentence id.
/// `fix` goes over the model's new text only, never over what stays.
fn ops_of(
    document: &Document,
    units: &[Unit],
    action: &str,
    args: &Map<String, Value>,
    named: std::ops::Range<usize>,
    fix: Fix<'_>,
) -> Result<Vec<Op>, String> {
    let text = args.get("text").and_then(Value::as_str).unwrap_or("");
    if let Some(list) = args.get("sentences") {
        if action != "replace" {
            return Err("Not proposed: `sentences` goes with `replace` - the sentences of the passage that change, each by its id with its new text.".into());
        }
        let Some(list) = list.as_array().filter(|l| !l.is_empty()) else {
            return Err("Not proposed: `sentences` is empty - list each sentence that changes, by its id, with its new text.".into());
        };
        let mut ops = Vec::with_capacity(list.len());
        for item in list {
            let id = item.get("id").and_then(Value::as_str).unwrap_or("");
            let Some(text) = item.get("text").and_then(Value::as_str) else {
                return Err(format!("Not proposed: the sentence `{id}` has no `text` - its new text, or \"\" to take it out."));
            };
            ops.push(Op {
                range: locate(document, units, id, Bare::FirstUnit)?,
                text: fix(text),
            });
        }
        return Ok(ops);
    }
    Ok(vec![named_op(document, units, action, named, &fix(text))?])
}

/// What the model's new text goes through before it is composed into the
/// run (the document's conventions, agent::settle); identity elsewhere.
pub type Fix<'a> = &'a mut dyn FnMut(&str) -> String;

/// A propose_edit item with what its ids name filled in: `anchor` the run's
/// text, `text` the run as it would read, and for an edit by sentences its
/// `hunks`. Err with what to tell the model when the ids don't name a place.
/// Already resolved arguments resolve to themselves.
pub fn resolve_edit(
    document: &Document,
    args: Map<String, Value>,
) -> Result<Map<String, Value>, String> {
    resolve_edit_with(document, args, &mut str::to_string)
}

/// [`resolve_edit`] with the model's new text put through `fix` first.
pub fn resolve_edit_with(
    document: &Document,
    mut args: Map<String, Value>,
    fix: Fix<'_>,
) -> Result<Map<String, Value>, String> {
    for key in ["anchor", "block", "last_block"] {
        if args.get(key).and_then(Value::as_str) == Some("") {
            args.remove(key);
        }
    }
    // The list sent as JSON text, as models sometimes write a nested list.
    if let Some(Value::String(list)) = args.get("sentences") {
        if let Ok(parsed @ Value::Array(_)) = serde_json::from_str::<Value>(list) {
            args.insert("sentences".into(), parsed);
        }
    }
    let Some(block) = args
        .get("block")
        .and_then(Value::as_str)
        .map(str::to_string)
    else {
        // Undecided text, the end, the cursor: the text is all new.
        if let Some(Value::String(text)) = args.get("text") {
            let fixed = fix(text);
            args.insert("text".into(), Value::String(fixed));
        }
        return Ok(args);
    };
    let last = args
        .get("last_block")
        .and_then(Value::as_str)
        .map(str::to_string);
    let (first_id, first_n) = parse_unit_id(&block);
    let (last_id, last_n) = match &last {
        Some(l) => parse_unit_id(l),
        None => (first_id, first_n),
    };
    let Some(run) = document.run(first_id, Some(last_id)) else {
        return Err(match &last {
            Some(l) => format!("Not proposed: `{block}` to `{l}` isn't a run of blocks the document has now - an id is from before a change or mistyped, or `last_block` comes before `block`. Use ids the document shows now, the first as `block`."),
            None => format!("Not proposed: no block has the id `{block}` - the document has changed since you saw it, or the id is mistyped. Use an id the document shows now (`k3f9` from `[#k3f9]`, `k3f9.2` from `[#k3f9.2]`)."),
        });
    };
    let whole = document.run_text(run).to_string();
    if args
        .get("anchor")
        .and_then(Value::as_str)
        .is_some_and(|a| a != whole)
    {
        return Err(QUOTE_IN_BLOCK.into());
    }
    if args
        .get("text")
        .and_then(Value::as_str)
        .is_some_and(has_marker)
    {
        return Err(MARKER_IN_TEXT.into());
    }
    let action = args
        .get("action")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    args.insert("block".into(), json!(document.blocks[run.0].id));
    if run.1 > run.0 {
        args.insert("last_block".into(), json!(document.blocks[run.1].id));
    } else {
        args.remove("last_block");
    }
    args.insert("anchor".into(), json!(whole));
    // Resolved before (its hunks are of this run): as it is.
    if !args.contains_key("sentences") && hunks_of(&args).is_some_and(|h| h == whole) {
        return Ok(args);
    }
    let by_units = args.contains_key("sentences")
        || args.contains_key(HUNKS_KEY)
        || first_n.is_some()
        || last_n.is_some();
    if !by_units {
        if let Some(Value::String(text)) = args.get("text") {
            let fixed = fix(text);
            args.insert("text".into(), Value::String(fixed));
        }
        return Ok(whole_text(document, run, &action, args));
    }
    let units = run_units(document, run);
    let named = {
        let a = locate(document, &units, &block, Bare::Block)?;
        let b = match &last {
            Some(l) => locate(document, &units, l, Bare::Block)?,
            None => a.clone(),
        };
        a.start..b.end
    };
    let ops = ops_of(document, &units, &action, &args, named, fix)?;
    let hunks = compose(document, &units, ops)?;
    args.insert("text".into(), json!(hunks_text(&hunks)));
    args.insert("action".into(), json!("replace"));
    args.insert(HUNKS_KEY.into(), json!(hunks));
    args.insert(UNITS_KEY.into(), json!(unit_texts(document, &units)));
    Ok(args)
}

/// The run a resolved item's hunks were made of: their `same` and `before`
/// texts joined.
fn hunks_of(args: &Map<String, Value>) -> Option<String> {
    let hunks = args.get(HUNKS_KEY)?.as_array()?;
    let mut run = String::new();
    for h in hunks {
        run.push_str(h.get("text").or_else(|| h.get("before"))?.as_str()?);
    }
    Some(run)
}

/// An item whose `text` is the run's whole new text: a rewrite of a run
/// keeps the run's pictures.
fn whole_text(
    document: &Document,
    (first, last): (usize, usize),
    action: &str,
    mut args: Map<String, Value>,
) -> Map<String, Value> {
    if action != "replace" || last == first {
        return args;
    }
    let Some(text) = args.get("text").and_then(Value::as_str) else {
        return args;
    };
    let run_blocks: Vec<&str> = document.blocks[first..=last]
        .iter()
        .map(|b| document.block_text(b))
        .collect();
    let (kept, swapped) = keep_pictures(&run_blocks, text, true);
    args.insert("text".into(), Value::String(kept));
    // For the tool's result: the model is told to use generate_image.
    if swapped > 0 {
        args.insert(PICTURES_KEPT_KEY.into(), json!(swapped));
    }
    let pictures: Vec<&str> = document.blocks[first..=last]
        .iter()
        .filter(|b| is_picture(document.block_text(b)))
        .map(|b| b.id.as_str())
        .collect();
    if !pictures.is_empty() {
        args.insert(PICTURES_IN_RUN_KEY.into(), json!(pictures));
    }
    args
}

#[cfg(test)]
#[path = "edit_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "edit_by_ids.rs"]
mod by_ids;
#[cfg(test)]
pub use by_ids::by_ids;
