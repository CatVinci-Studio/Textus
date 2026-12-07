//! How an edit by units becomes the run's hunks: the one composer, for a
//! finished call (`resolve_edit`) and for what a call has completed while it
//! streams or when it is stopped (agent::drafts).

use super::edit::{Hunk, Unit};
use super::sentences::unit_spans;
use super::{is_picture, Document};

/// One edit by units: `units[range]` become `text` ("" takes them out).
#[derive(Debug, Clone)]
pub(crate) struct Op {
    pub range: std::ops::Range<usize>,
    pub text: String,
}

/// Told when the model wrote an id into the text.
pub(crate) const MARKER_IN_TEXT: &str = "Not proposed: `text` has an id in it (`[#…]`). Ids only name places; write the text without them.";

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

/// The op an item that names its place by `block` (and `last_block`) makes:
/// `named` is the units those ids name. Next to a sentence is inside its
/// paragraph: that sentence with the new one before or after it.
pub(crate) fn named_op(
    document: &Document,
    units: &[Unit],
    action: &str,
    named: std::ops::Range<usize>,
    text: &str,
) -> Result<Op, String> {
    let core = |r: &std::ops::Range<usize>| {
        document.text[units[r.start].start..units[r.end - 1].end].to_string()
    };
    Ok(match action {
        "replace" => Op {
            range: named,
            text: text.into(),
        },
        "delete" => Op {
            range: named,
            text: String::new(),
        },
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
    })
}

/// The run's hunks with `ops` made, in document order whatever order they
/// came in; every unit no op names stays as it was, byte for byte. Err with
/// what to tell the model when two ops name one unit, an op's text has an id
/// in it, or an op would change a picture.
pub(crate) fn compose(
    document: &Document,
    units: &[Unit],
    mut ops: Vec<Op>,
) -> Result<Vec<Hunk>, String> {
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
    let same = |u: &Unit| Hunk::Same {
        text: document.text[u.start..u.end].into(),
    };
    let mut hunks = Vec::new();
    let mut at = 0;
    for op in &ops {
        hunks.extend(units[at..op.range.start].iter().map(same));
        let (a, b) = (&units[op.range.start], &units[op.range.end - 1]);
        let whole_blocks = a.n == 1 && b.last_in_block;
        let before = &document.text[a.start..b.end];
        let mut made = op_hunks(before, whole_blocks, &op.text);
        if op.range.len() > 1 {
            for hunk in &mut made {
                if let Hunk::Change {
                    before: was, parts, ..
                } = hunk
                {
                    if was == before {
                        *parts = units[op.range.clone()]
                            .iter()
                            .map(|u| document.text[u.start..u.end].to_string())
                            .collect();
                    }
                }
            }
        }
        hunks.extend(made);
        at = op.range.end;
    }
    hunks.extend(units[at..].iter().map(same));
    Ok(hunks)
}

/// The run as the hunks have it: what they keep and what they change to.
pub(crate) fn hunks_text(hunks: &[Hunk]) -> String {
    let text: String = hunks
        .iter()
        .map(|h| match h {
            Hunk::Same { text } => text.as_str(),
            Hunk::Change { after, .. } => after.as_str(),
        })
        .collect();
    text.trim_end().to_string()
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
            parts: Vec::new(),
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
                    parts: Vec::new(),
                },
            ];
        }
        if new[sl..el].trim_end() == core {
            return vec![
                Hunk::Change {
                    before: String::new(),
                    after: new[..sl].to_string(),
                    parts: Vec::new(),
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
        parts: Vec::new(),
    }]
}

/// Whether text carries an id marker the model copied from the document.
pub(crate) fn has_marker(text: &str) -> bool {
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
