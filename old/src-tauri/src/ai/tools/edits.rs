//! propose_edit: an edit the writer accepts or rejects, the blocks it
//! names checked against the document before it is offered.

use super::*;

pub(crate) const PROPOSE_EDIT_TOOL_NAME: &str = "propose_edit";
/// How a valid proposal's result starts - and a valid comment's below:
/// such a call needs nothing more from the model (ToolOutput::settled).
pub(super) const EDIT_PROPOSED: &str = "Edit proposed";
const UNCHANGED: &str = "Not proposed: `text` is the same as the passage it replaces, so nothing would change. If the passage already reads as asked, say so in your reply; otherwise send the proposal with the new text.";

/// Told after a rewrite whose text swapped a document's picture for a new
/// one: the original stays in it, and the new one is the picture tool's.
const PICTURE_KEPT_NOTE: &str = " A picture of the document you rewrote is kept as it was in it: text edits never change a picture. To change that picture, call generate_image with its block, in this reply.";

/// The edit operations the frontend applies, and what each needs: one list
/// with the frontend's (src/editor/markdown/edit-actions.json), so a
/// proposal that validates here can be applied there.
#[derive(serde::Deserialize)]
struct EditRule {
    action: String,
    /// Found by an anchor in the document; the others act on the user's
    /// captured selection (which may not be unique), the caret or the end.
    anchored: bool,
    text: bool,
}

static EDIT_RULES: std::sync::LazyLock<Vec<EditRule>> = std::sync::LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../../src/editor/markdown/edit-actions.json"
    ))
    .expect("src/editor/markdown/edit-actions.json is the edit actions' list")
});

/// The actions, as the tool's schema offers them.
pub(crate) fn edit_actions() -> Vec<&'static str> {
    EDIT_RULES.iter().map(|r| r.action.as_str()).collect()
}

fn rule(action: &str) -> Option<&'static EditRule> {
    EDIT_RULES.iter().find(|r| r.action == action)
}

pub(crate) fn needs_anchor(action: &str) -> bool {
    rule(action).is_none_or(|r| r.anchored)
}

pub(super) fn needs_text(action: &str) -> bool {
    rule(action).is_none_or(|r| r.text)
}

/// Changes nothing itself: the document only changes when the user accepts.
/// Validates the proposal by the frontend's rules, so the model gets feedback
/// instead of the user getting a revision that can't land: Ok when it is
/// proposed, Err with what the model has to answer when it is refused.
pub(super) fn propose_edit(ctx: &ToolContext, arguments: &str) -> Result<Proposed, String> {
    let parsed: serde_json::Value = match serde_json::from_str(arguments) {
        Ok(v) => v,
        Err(_) => {
            return Err("Invalid arguments - expected JSON with an `action` string.".to_string())
        }
    };
    let action = parsed.get("action").and_then(|v| v.as_str()).unwrap_or("");
    if rule(action).is_none() {
        return Err(format!(
            "Unknown action `{action}`. Use one of: {}.",
            edit_actions().join(", ")
        ));
    }

    // What the edit is about: what its blocks name, else the words it quotes.
    let anchor = match ctx.document.target_span(&parsed) {
        Some((from, to)) => &ctx.document.text[from..to],
        None => parsed.get("anchor").and_then(|v| v.as_str()).unwrap_or(""),
    };
    // A block it names that isn't there is said as that. Words its block doesn't
    // hold but undecided proposed text does (a rewrite of that block, quoted as
    // written) go into that proposal.
    let mut quote_joins = false;
    if needs_anchor(action) && parsed.get("block").is_some() {
        if let Err(problem) = crate::ai::doc_blocks::check_edit(ctx.document, &parsed) {
            let block = parsed.get("block").and_then(|v| v.as_str()).unwrap_or("");
            let last = parsed.get("last_block").and_then(|v| v.as_str());
            let in_run = ctx.document.run(block, last).is_some();
            if !(in_run && !anchor.is_empty() && quotes_undecided(ctx, anchor)) {
                return Err(problem);
            }
            quote_joins = true;
        }
    }
    let has_text = parsed.get("text").and_then(|v| v.as_str()).is_some();
    if needs_text(action) && !has_text {
        return Err(format!("`{action}` requires `text` - the new content."));
    }
    let mut joins = false;
    let mut again = false;
    if needs_anchor(action) {
        if anchor.is_empty() {
            return Err(format!(
                "`{action}` requires `anchor` - the exact document text the edit targets."
            ));
        }
        let named = parsed.get("block").is_some() && !quote_joins;
        if !named {
            // Text proposed and not decided yet - this request's or an
            // earlier one's - has no block: the edit quotes it, and goes
            // into that proposal.
            if !quotes_undecided(ctx, anchor) {
                return Err(crate::ai::doc_blocks::NO_BLOCK.to_string());
            }
            joins = true;
        } else if let Err(problem) = crate::ai::doc_blocks::check_edit(ctx.document, &parsed) {
            return Err(problem);
        } else if let Some(rewrite) = ctx
            .undecided
            .iter()
            .find(|edit| !edit.replaced.is_empty() && edit.replaced.contains(anchor))
        {
            // Document text an undecided rewrite replaces: the user sees the rewrite
            // there. Where the rewrite still has those words the edit goes into it, and
            // a new version of the whole passage takes its place.
            again = action == "replace" && anchor == rewrite.replaced;
            if !again {
                if rewrite.text.matches(anchor).count() != 1 || !quotes_undecided(ctx, anchor) {
                    return Err("Not proposed: that passage is one you rewrote earlier and the user hasn't decided on yet - they see your rewrite in its place, and an edit of the old text can't be applied beside it. Anchor in the rewrite's text instead (quote it as you proposed it): the edit goes into that proposal.".to_string());
                }
                joins = true;
            }
        }
    }

    // The frontend later appends a status note to this result. The size of the
    // change is measured here so the reply can rest on it instead of guessing.
    let text = parsed.get("text").and_then(|v| v.as_str()).unwrap_or("");
    // A rewrite that changes nothing: shown, it read as the passage taken out
    // and put back.
    if action == "replace" && !again && text.trim_matches('\n') == anchor.trim_matches('\n') {
        return Err(UNCHANGED.to_string());
    }
    if let Some(problem) = degenerate_replacement(action, anchor, text) {
        // Refused once; the identical call again means it ("replace this
        // sentence with TBD").
        let key = format!("{anchor}\0{text}");
        let mut ledger = ctx.proposed.lock().unwrap_or_else(|e| e.into_inner());
        if !ledger.refused_short.contains(&key) {
            ledger.refused_short.push(key);
            return Err(problem);
        }
    }
    // A second proposal for a passage this reply already changes: only one could
    // ever be applied, so the first stands and the copy is refused.
    if !joins && matches!(action, "replace" | "delete" | "replace_selection") {
        let passage = match action {
            "replace_selection" => ProposedPassage::selection(),
            _ => ProposedPassage::at(ctx.document.target_span(&parsed), anchor),
        };
        let mut ledger = ctx.proposed.lock().unwrap_or_else(|e| e.into_inner());
        if ledger.passages.iter().any(|p| p.overlaps(&passage)) {
            return Err("Not proposed: an edit you already proposed in this reply covers this passage, and overlapping proposals can't both be applied. The first one stands - don't send another; describe it in your reply.".to_string());
        }
        ledger.passages.push(passage);
    }
    let size = match action {
        "replace" => {
            let (from, unit) = text_size(anchor);
            let (to, _) = text_size(text);
            format!(" It replaces {from} {unit} with {to}.")
        }
        "delete" => {
            let (n, unit) = text_size(anchor);
            format!(" It removes {n} {unit}.")
        }
        "replace_selection" => String::new(),
        _ => {
            let (n, unit) = text_size(text);
            format!(" It adds {n} {unit}.")
        }
    };
    // "Even if it falls short": told the size, the model sent a second, shorter
    // overlapping proposal to meet a target.
    let mut unmade = String::new();
    let joined = if joins {
        Some(super::joins::join(ctx, action, anchor, text)?)
    } else {
        None
    };
    if !text.is_empty() {
        let mut ledger = ctx.proposed.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(problem) = ledger.pictures_problem(text) {
            return Err(problem);
        }
        // A joined edit's text is in its host's now, which the ledger keeps.
        if joined.is_none() {
            ledger.texts.push(text.to_string());
        }
        unmade = ledger.take_unmade().unwrap_or_default();
        unmade.push_str(&ledger.pictures_placed(text));
    }
    // A rewrite that swapped a picture keeps the original: the swap is
    // generate_image's. One that kept its pictures says so too, with their ids,
    // or the model thought the picture already changed.
    if parsed
        .get(crate::ai::doc_blocks::PICTURES_KEPT_KEY)
        .is_some()
    {
        unmade.push_str(PICTURE_KEPT_NOTE);
    }
    // Said last, after what to reply: said before it, the reply came first
    // and the turn ended there.
    let pictures = parsed
        .get(crate::ai::doc_blocks::PICTURES_IN_RUN_KEY)
        .and_then(|v| v.as_array())
        .filter(|ids| !ids.is_empty() && parsed.get(crate::ai::doc_blocks::PICTURES_KEPT_KEY).is_none())
        .map(|ids| {
            let ids: Vec<String> = ids
                .iter()
                .filter_map(|id| id.as_str().map(|id| format!("[#{id}]")))
                .collect();
            format!(
                " Its pictures ({}) still show what they showed; only a description you changed is taken. If the user asked for a picture to change too, it hasn't yet: before you reply, redo it with generate_image, `replace` with its block.",
                ids.join(", ")
            )
        })
        .unwrap_or_default();
    let into = if joins {
        " It changes text you proposed that the user hasn't decided on yet: it goes into that proposal, which now reads with it."
    } else if again {
        " It takes the place of your earlier rewrite of that passage, which the user hadn't decided on."
    } else {
        ""
    };
    Ok(Proposed {
        text: format!("{EDIT_PROPOSED} - the user now sees it in the document.{into}{size}{unmade} (Counts here are for you, measured the way measure_text does; the user never sees this note, so don't refer to it.) This is your proposal for that passage in this reply - don't send another one for it, even if it falls short of a target: say so in your reply instead. In your reply, say in a sentence or two what you proposed and why; don't repeat the text or list what you kept.{pictures}"),
        call_arguments: joined.map(|joined| super::joins::recorded(parsed.clone(), joined)),
    })
}

/// Whether `anchor` is quoted from exactly one place in text proposed and
/// not decided yet: this request's proposals and earlier ones'.
fn quotes_undecided(ctx: &ToolContext, anchor: &str) -> bool {
    let ledger = ctx.proposed.lock().unwrap_or_else(|e| e.into_inner());
    let found: usize = ledger
        .texts
        .iter()
        .map(String::as_str)
        .chain(
            ctx.undecided
                .iter()
                .map(|edit| ledger.undecided_now(&edit.text)),
        )
        .map(|text| text.matches(anchor).count())
        .sum();
    found == 1
}

/// How long a stretch of text is, in the unit its language counts in:
/// characters for Chinese and Japanese, words otherwise, exactly as
/// measure_text counts.
pub(super) fn text_size(text: &str) -> (usize, &'static str) {
    // A picture's line is no part of the text's length.
    let without_pictures: String = text
        .lines()
        .filter(|line| !line.trim_start().starts_with("!["))
        .collect::<Vec<_>>()
        .join("\n");
    let text = without_pictures.as_str();
    let cjk = text
        .chars()
        .filter(|c| crate::ai::rules::text::is_cjk(*c))
        .count();
    let words = text
        .split_whitespace()
        .filter(|w| {
            w.chars()
                .any(|c| c.is_alphanumeric() && !crate::ai::rules::text::is_cjk(c))
        })
        .count();
    if cjk > words {
        (
            crate::ai::rules::measure::graphemes(text.trim()),
            "characters",
        )
    } else {
        (crate::ai::rules::measure::words(text), "words")
    }
}

/// A replacement that can't be what the model meant: a whole CJK clause
/// replaced by one short Latin token. Refused so the model resends; the
/// identical call sent again goes through ("replace the sentence with TBD").
pub(super) fn degenerate_replacement(action: &str, anchor: &str, text: &str) -> Option<String> {
    if action != "replace" {
        return None;
    }
    let anchor_cjk = anchor
        .chars()
        .filter(|&c| crate::ai::rules::text::is_cjk(c))
        .count();
    let text = text.trim();
    let latin_token = !text.is_empty()
        && text.chars().count() <= 12
        && !text.contains(char::is_whitespace)
        && !text.chars().any(crate::ai::rules::text::is_cjk);
    (anchor_cjk >= 12 && latin_token).then(|| {
        format!("Not proposed: `text` is only \"{text}\", which looks cut off for a passage this long. Send the proposal again with the full new text - or, if the user really asked for exactly this text, send the same call again unchanged.")
    })
}

/// One character's plain form: typographic quotes, dashes, full-width ASCII and
/// non-breaking spaces folded to ASCII. One char in, one out, so positions align.
pub(crate) fn normalize_char(c: char) -> char {
    match c {
        '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{2032}' => '\'',
        '\u{201C}' | '\u{201D}' | '\u{201E}' | '\u{2033}' => '"',
        '\u{2010}'..='\u{2015}' | '\u{2212}' => '-',
        '\u{00A0}' | '\u{2007}' | '\u{202F}' | '\u{3000}' => ' ',
        '\u{FF01}'..='\u{FF5E}' => char::from_u32(c as u32 - 0xFEE0).unwrap_or(c),
        _ => c,
    }
}
