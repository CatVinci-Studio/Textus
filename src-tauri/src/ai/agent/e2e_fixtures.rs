//! The edits the e2e tests script, as this backend tells them to the window:
//! each call of `e2e/fixtures/ai-edits.json` (written as quoted words, the
//! way a test reads) is turned into the call a model sends now, by ids, and
//! run through the stream (agent::drafts) and the settling (agent::settle).
//! What comes out is `e2e/fixtures/generated/ai-edits.json`, which the e2e
//! stand-ins replay; a call the backend would refuse fails here. Written by
//! `npm run bindings`, and checked current like the bindings.

use super::drafts::DraftStream;
use super::*;
use crate::ai::doc_blocks::edit::{by_ids, run_units};
use serde_json::{json, Map, Value};
use std::path::PathBuf;

fn fixtures() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../e2e/fixtures")
}

/// `args` as the model sends them: a quoted run by its block ids, each
/// `sentences` item's `quote` by the id of the sentence it is.
fn as_model_sends(document: &Document, args: &Value) -> Value {
    let mut v = args.clone();
    let o = v.as_object_mut().expect("a call's arguments are an object");
    if let Some(Value::Array(items)) = o.get("sentences").cloned() {
        let anchor = o
            .remove("anchor")
            .and_then(|a| a.as_str().map(str::to_string));
        let run = anchor
            .as_deref()
            .and_then(|a| whole_run(document, a))
            .expect("a `sentences` call quotes a whole run as its anchor");
        o.insert("block".into(), json!(document.blocks[run.0].id));
        if run.1 > run.0 {
            o.insert("last_block".into(), json!(document.blocks[run.1].id));
        }
        let units = run_units(document, run);
        let items: Vec<Value> = items
            .iter()
            .map(|item| {
                let quote = item["quote"].as_str().expect("each sentence has its quote");
                let unit = units
                    .iter()
                    .find(|u| document.text[u.start..u.end].trim() == quote.trim())
                    .unwrap_or_else(|| panic!("no sentence reads `{quote}`"));
                let block = &document.blocks[unit.block].id;
                let id = match unit.n {
                    1 => block.clone(),
                    n => crate::ai::doc_blocks::sentences::unit_id(block, n),
                };
                json!({"id": id, "text": item["text"]})
            })
            .collect();
        o.insert("sentences".into(), Value::Array(items));
        return order(v);
    }
    let anchor = o.get("anchor").and_then(Value::as_str).map(str::to_string);
    if let Some(run) = anchor.as_deref().and_then(|a| whole_run(document, a)) {
        o.remove("anchor");
        o.insert("block".into(), json!(document.blocks[run.0].id));
        if run.1 > run.0 {
            o.insert("last_block".into(), json!(document.blocks[run.1].id));
        }
        return order(v);
    }
    order(by_ids(document, v))
}

/// The run of blocks whose text is exactly `anchor`.
fn whole_run(document: &Document, anchor: &str) -> Option<(usize, usize)> {
    let n = document.blocks.len();
    (0..n)
        .flat_map(|a| (a..n).map(move |b| (a, b)))
        .find(|&run| document.run_text(run) == anchor)
}

/// Keys in the schema's order, as a model writes them.
fn order(v: Value) -> Value {
    let Value::Object(mut args) = v else { return v };
    let mut out = Map::new();
    for key in [
        "action",
        "block",
        "last_block",
        "anchor",
        "sentences",
        "text",
    ] {
        if let Some(value) = args.remove(key) {
            out.insert(key.into(), value);
        }
    }
    out.extend(args);
    Value::Object(out)
}

/// One call: what the model sends, what the window is told as it streams
/// (`chunk` characters at a time), and the call as it is settled.
fn generate_call(document: &Document, id: &str, args: &Value, chunk: usize) -> Value {
    let model = as_model_sends(document, args);
    let sent = model.to_string();
    let drafts = DraftStream::new(document);
    let events = std::sync::Mutex::new(Vec::new());
    let send = |e: StreamEvent| events.lock().unwrap().push(e);
    drafts.feed(
        ProviderEvent::ToolStart {
            call_id: id,
            name: tools::PROPOSE_EDIT_TOOL_NAME,
        },
        &send,
        &|_| {},
    );
    let chars: Vec<char> = sent.chars().collect();
    for piece in chars.chunks(chunk) {
        let delta: String = piece.iter().collect();
        drafts.feed(
            ProviderEvent::ToolArgs {
                call_id: id,
                delta: &delta,
            },
            &send,
            &|_| {},
        );
    }
    let call = AgentTurn::ToolCall {
        call_id: id.into(),
        name: tools::PROPOSE_EDIT_TOOL_NAME.into(),
        arguments: sent.clone(),
        reasoning: None,
    };
    let (StepResult::ToolCalls(calls), _) = super::settle::postfix_step(
        StepResult::ToolCalls(vec![call]),
        document,
        &Conventions::default(),
    ) else {
        unreachable!()
    };
    let AgentTurn::ToolCall { arguments, .. } = &calls[0] else {
        unreachable!()
    };
    let settled: Value = serde_json::from_str(arguments).expect("settled arguments");
    if let Err(problem) = doc_blocks::check_edit(document, &model) {
        panic!("the backend refuses call `{id}`: {problem}");
    }
    json!({
        "id": id,
        "model": sent,
        "events": events.into_inner().unwrap(),
        "arguments": settled.to_string(),
    })
}

fn generate(cases: &Value) -> Value {
    let mut out = Map::new();
    // ("_" is the file's note.)
    for (name, case) in cases.as_object().expect("cases by name") {
        if !case.is_object() {
            continue;
        }
        let markdown = case["markdown"].as_str().expect("a case's markdown");
        let document = Document::from_markdown(markdown);
        let chunk = case.get("chunk").and_then(Value::as_u64).unwrap_or(6) as usize;
        let calls: Vec<Value> = case["calls"]
            .as_array()
            .expect("a case's calls")
            .iter()
            .map(|c| {
                let id = c["id"].as_str().expect("a call's id");
                generate_call(&document, id, &c["args"], chunk)
            })
            .collect();
        out.insert(name.clone(), json!({ "calls": calls }));
    }
    Value::Object(out)
}

#[test]
fn generated_e2e_fixtures_are_current() {
    let cases: Value = serde_json::from_str(
        &std::fs::read_to_string(fixtures().join("ai-edits.json")).expect("the e2e edit cases"),
    )
    .expect("the e2e edit cases are JSON");
    let generated = serde_json::to_string_pretty(&generate(&cases)).unwrap() + "\n";
    let path = fixtures().join("generated/ai-edits.json");
    if std::fs::read_to_string(&path).ok().as_deref() == Some(generated.as_str()) {
        return;
    }
    assert!(
        std::env::var_os("TEXTUS_WRITE_BINDINGS").is_some(),
        "e2e/fixtures/generated/ai-edits.json is out of date with the backend: run `npm run bindings`"
    );
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, generated).expect("write the e2e fixtures");
}
