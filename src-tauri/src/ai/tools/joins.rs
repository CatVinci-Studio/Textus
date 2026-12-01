//! An edit of text proposed and not decided yet goes into that proposal:
//! its host's text with the edit made ([`edited_text`]), made here and
//! recorded in the edit's call (`joined`), which is what the window shows.

use super::*;
use crate::ai::images::edited_text;
use serde_json::Value;

/// The key a joined edit's call records its host's text under: `into`, as
/// it read, and `text`, with the edit made. Not the model's to write.
pub const JOINED_KEY: &str = "joined";

pub(super) struct Joined {
    into: String,
    text: String,
}

/// `anchor`'s edit made in the one undecided text holding it - this
/// request's proposals' or an earlier request's, as they read now - which
/// reads with it from now on.
pub(super) fn join(
    ctx: &ToolContext,
    action: &str,
    anchor: &str,
    add: &str,
) -> Result<Joined, String> {
    let mut ledger = ctx.proposed.lock().unwrap_or_else(|e| e.into_inner());
    let mine = ledger.texts.iter().position(|t| t.contains(anchor));
    let into = match mine {
        Some(i) => ledger.texts[i].clone(),
        None => ctx
            .undecided
            .iter()
            .map(|edit| ledger.undecided_now(&edit.text).to_string())
            .find(|text| text.contains(anchor))
            .ok_or_else(|| crate::ai::doc_blocks::NO_BLOCK.to_string())?,
    };
    let text = edited_text(&into, action, anchor, add).ok_or_else(|| {
        format!("Not proposed: `{action}` can't go into the proposal it quotes. Quote words it has exactly once, and use replace, delete, insert_after or insert_before.")
    })?;
    match mine {
        Some(i) => ledger.texts[i].clone_from(&text),
        None => ledger.rewrite_undecided(&into, &text),
    }
    Ok(Joined { into, text })
}

/// A joined edit's call as it is recorded: its host's text before and after.
pub(super) fn recorded(mut args: Value, joined: Joined) -> String {
    args[JOINED_KEY] = serde_json::json!({ "into": joined.into, "text": joined.text });
    args.to_string()
}
