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
/// `SentenceHunk` (src/ai/revision/sentence-diff.ts). Joined, the `same`
/// and `before` texts are the run; the `same` and `after` texts its new text.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Hunk {
    Same { text: String },
    Change { before: String, after: String },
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

/// Told when the model wrote an id into the text.
const MARKER_IN_TEXT: &str = "Not proposed: `text` has an id in it (`[#…]`). Ids only name places; write the text without them.";

/// An id to an index into `units`: the block's first unit for a block id
/// (`whole`: its whole span instead), or the unit it names.
pub(crate) fn locate(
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
pub(crate) enum Bare {
    Block,
    FirstUnit,
}

/// What joins two sentences of a text: nothing in CJK text, else a space.
fn joiner(text: &str) -> &'static str {
    if text.chars().any(crate::ai::rules::text::is_cjk) {
        ""
    } else {
        " "
    }
}

/// The whitespace a text ends with.
fn trailing_ws(text: &str) -> &str {
    &text[text.trim_end().len()..]
}

/// One edit by units: `units[range]` become `text` ("" takes them out).
struct Op {
    range: std::ops::Range<usize>,
    text: String,
}

/// The hunks of `before` (whole units) becoming `text`. New text that is
/// the one original sentence with more before or after it is that sentence
/// kept and the rest added - exactly, by equal text.
fn op_hunks(before: &str, whole_blocks: bool, text: &str) -> Vec<Hunk> {
    let ws = trailing_ws(before);
    let new = text.trim();
    if new.is_empty() {
        // Taking out a sentence keeps the block break after it, unless its
        // whole block goes.
        let after = if !whole_blocks && ws.contains('\n') {
            ws
        } else {
            ""
        };
        return vec![Hunk::Change {
            before: before.into(),
            after: after.into(),
        }];
    }
    let core = before.trim_end();
    if new == core {
        return vec![Hunk::Same {
            text: before.into(),
        }];
    }
    let spans = unit_spans(new, "paragraph");
    if spans.len() > 1 && !core.is_empty() {
        let (s0, e0) = spans[0];
        let (sl, el) = spans[spans.len() - 1];
        if new[s0..e0].trim_end() == core && !ws.contains('\n') {
            return vec![
                Hunk::Same {
                    text: before.into(),
                },
                Hunk::Change {
                    before: String::new(),
                    after: format!("{}{ws}", new[e0..].trim_start()),
                },
            ];
        }
        if new[sl..el].trim_end() == core {
            return vec![
                Hunk::Change {
                    before: String::new(),
                    after: new[..sl].to_string(),
                },
                Hunk::Same {
                    text: before.into(),
                },
            ];
        }
    }
    vec![Hunk::Change {
        before: before.into(),
        after: format!("{new}{ws}"),
    }]
}

/// The ops an item names: its `sentences`, or its own text at a sentence id.
fn ops_of(
    document: &Document,
    units: &[Unit],
    action: &str,
    args: &Map<String, Value>,
    named: std::ops::Range<usize>,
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
                text: text.to_string(),
            });
        }
        return Ok(ops);
    }
    let core = |r: &std::ops::Range<usize>| {
        document.text[units[r.start].start..units[r.end - 1].end].to_string()
    };
    Ok(vec![match action {
        "replace" => Op {
            range: named,
            text: text.into(),
        },
        "delete" => Op {
            range: named,
            text: String::new(),
        },
        // Next to a sentence, inside its paragraph: that sentence with the
        // new one before or after it.
        "insert_after" => {
            let at = named.end - 1..named.end;
            let kept = core(&at);
            Op {
                text: format!("{}{}{}", kept.trim_end(), joiner(&kept), text.trim()),
                range: at,
            }
        }
        "insert_before" => {
            let at = named.start..named.start + 1;
            let kept = core(&at);
            Op {
                text: format!("{}{}{}", text.trim(), joiner(&kept), kept.trim_end()),
                range: at,
            }
        }
        other => {
            return Err(format!(
                "Not proposed: `{other}` doesn't take a sentence id."
            ))
        }
    }])
}

/// A propose_edit item with what its ids name filled in: `anchor` the run's
/// text, `text` the run as it would read, and for an edit by sentences its
/// `hunks`. Err with what to tell the model when the ids don't name a place.
/// Already resolved arguments resolve to themselves.
pub fn resolve_edit(
    document: &Document,
    mut args: Map<String, Value>,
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
    let mut ops = ops_of(document, &units, &action, &args, named)?;
    ops.sort_by_key(|op| op.range.start);
    for pair in ops.windows(2) {
        if pair[1].range.start < pair[0].range.end {
            return Err("Not proposed: two items of `sentences` name the same sentence. Give each sentence once, its new text whole.".into());
        }
    }
    for op in &ops {
        if has_marker(&op.text) {
            return Err(MARKER_IN_TEXT.into());
        }
        let picture = units[op.range.clone()]
            .iter()
            .any(|u| is_picture(&document.text[u.start..u.end]));
        if picture {
            return Err("Not proposed: a text edit never changes a picture. To change one, call generate_image with its block.".into());
        }
    }
    let mut hunks = Vec::new();
    let mut at = 0;
    for op in &ops {
        for u in &units[at..op.range.start] {
            hunks.push(Hunk::Same {
                text: document.text[u.start..u.end].into(),
            });
        }
        let (a, b) = (&units[op.range.start], &units[op.range.end - 1]);
        let whole_blocks = a.n == 1 && b.last_in_block;
        hunks.extend(op_hunks(
            &document.text[a.start..b.end],
            whole_blocks,
            &op.text,
        ));
        at = op.range.end;
    }
    for u in &units[at..] {
        hunks.push(Hunk::Same {
            text: document.text[u.start..u.end].into(),
        });
    }
    let text: String = hunks
        .iter()
        .map(|h| match h {
            Hunk::Same { text } => text.as_str(),
            Hunk::Change { after, .. } => after.as_str(),
        })
        .collect();
    args.insert("action".into(), json!("replace"));
    args.insert("text".into(), json!(text.trim_end()));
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

/// Whether text carries an id marker the model copied from the document.
fn has_marker(text: &str) -> bool {
    text.match_indices("[#").any(|(i, _)| {
        let after = &text[i + 2..];
        after.find(']').is_some_and(|n| {
            (4..=12).contains(&n)
                && after[..n]
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.')
        })
    })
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
