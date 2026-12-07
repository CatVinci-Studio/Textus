//! A test's call written as quoted words, as the model sends it now.

use super::*;

/// For tests written as a model quoting words: the call as the model sends
/// it now, by ids. Words inside one sentence become that sentence's id with
/// the sentence changed; a whole block, its id. Words in no block (undecided
/// text) stay a quote.
pub fn by_ids(document: &Document, mut v: Value) -> Value {
    let Some(anchor) = v.get("anchor").and_then(Value::as_str).map(str::to_string) else {
        return v;
    };
    if v.get("block").is_some() {
        return v;
    }
    let holding: Vec<usize> = (0..document.blocks.len())
        .filter(|&b| {
            document
                .block_text(&document.blocks[b])
                .contains(anchor.as_str())
        })
        .collect();
    let [b] = holding[..] else { return v };
    let block = &document.blocks[b];
    let o = v.as_object_mut().unwrap();
    o.insert("block".into(), json!(block.id));
    o.remove("anchor");
    if document.block_text(block) == anchor {
        return v;
    }
    let units = run_units(document, (b, b));
    let Some(unit) = units
        .iter()
        .find(|u| document.text[u.start..u.end].contains(anchor.as_str()))
    else {
        return v;
    };
    let id = if unit.n == 1 {
        block.id.clone()
    } else {
        crate::ai::doc_blocks::sentences::unit_id(&block.id, unit.n)
    };
    let action = o
        .get("action")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let with = o
        .get("text")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let sentence = document.text[unit.start..unit.end].trim_end();
    match action.as_str() {
        "replace" | "delete" => {
            let with = if action == "delete" {
                ""
            } else {
                with.as_str()
            };
            o.insert("action".into(), json!("replace"));
            o.remove("text");
            o.insert(
                "sentences".into(),
                json!([{ "id": id, "text": sentence.replacen(anchor.as_str(), with, 1) }]),
            );
        }
        _ => {
            o.insert("block".into(), json!(id));
        }
    }
    v
}
