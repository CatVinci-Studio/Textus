use super::*;
use crate::ai::doc_blocks::{annotate, Document};

fn doc() -> Document {
    Document::from_markdown(
        "# Notes\n\nThe cat sat. It was warm. Then it slept.\n\nA second paragraph here.\n\n![Cat](cat.png)",
    )
}

fn resolve(document: &Document, args: Value) -> Result<Map<String, Value>, String> {
    resolve_edit(document, args.as_object().unwrap().clone())
}

fn hunks(v: &Map<String, Value>) -> Vec<(String, String, String)> {
    v[HUNKS_KEY]
        .as_array()
        .unwrap()
        .iter()
        .map(|h| {
            let s = |k: &str| h.get(k).and_then(Value::as_str).unwrap_or("").to_string();
            (s("kind"), s("text") + &s("before"), s("after"))
        })
        .collect()
}

#[test]
fn the_document_shows_an_id_before_each_sentence() {
    let d = doc();
    let id = &d.blocks[1].id;
    let shown = annotate(&d, 0, d.len());
    assert!(
        shown.contains(&format!(
            "[#{id}] The cat sat. [#{id}.2] It was warm. [#{id}.3] Then it slept."
        )),
        "{shown}"
    );
    // A heading and a picture are one unit each: no sentence ids.
    assert!(!shown.contains(&format!("{}.2", d.blocks[0].id)));
}

#[test]
fn only_the_named_sentences_change_and_the_rest_stays_byte_for_byte() {
    let d = doc();
    let (p, q) = (&d.blocks[1].id, &d.blocks[2].id);
    let v = resolve(
        &d,
        json!({"action": "replace", "block": p, "last_block": q, "sentences": [
            {"id": format!("{p}.2"), "text": "It was very warm."},
            {"id": q, "text": "A second, shorter one."},
        ]}),
    )
    .unwrap();
    assert_eq!(
        v["anchor"],
        "The cat sat. It was warm. Then it slept.\n\nA second paragraph here."
    );
    assert_eq!(
        v["text"],
        "The cat sat. It was very warm. Then it slept.\n\nA second, shorter one."
    );
    let h = hunks(&v);
    assert_eq!(h[0], ("same".into(), "The cat sat. ".into(), "".into()));
    assert_eq!(
        h[1],
        (
            "change".into(),
            "It was warm. ".into(),
            "It was very warm. ".into()
        )
    );
    assert_eq!(
        h[2],
        ("same".into(), "Then it slept.\n\n".into(), "".into())
    );
    assert_eq!(
        h[3],
        (
            "change".into(),
            "A second paragraph here.".into(),
            "A second, shorter one.".into()
        )
    );
    // Resolved again (the tool, the history), it reads the same.
    assert_eq!(resolve(&d, Value::Object(v.clone())).unwrap(), v);
}

#[test]
fn a_sentence_id_alone_names_that_sentence() {
    let d = doc();
    let p = &d.blocks[1].id;
    let v = resolve(&d, json!({"action": "delete", "block": format!("{p}.2")})).unwrap();
    assert_eq!(v["action"], "replace");
    assert_eq!(v["block"], *p);
    assert_eq!(v["text"], "The cat sat. Then it slept.");
    let v = resolve(
        &d,
        json!({"action": "insert_after", "block": format!("{p}.1"), "text": "Purring."}),
    )
    .unwrap();
    assert_eq!(
        v["text"],
        "The cat sat. Purring. It was warm. Then it slept."
    );
    // Kept and added, not struck and written again.
    assert_eq!(
        hunks(&v)[0],
        ("same".into(), "The cat sat. ".into(), "".into())
    );
    assert_eq!(
        hunks(&v)[1],
        ("change".into(), "".into(), "Purring. ".into())
    );
    let v = resolve(
        &d,
        json!({"action": "insert_before", "block": format!("{p}.3"), "text": "Later."}),
    )
    .unwrap();
    assert_eq!(v["text"], "The cat sat. It was warm. Later. Then it slept.");
}

#[test]
fn cjk_sentences_join_without_a_space() {
    let d = Document::from_markdown("猫坐着。很暖和。");
    let p = &d.blocks[0].id;
    let v = resolve(
        &d,
        json!({"action": "insert_after", "block": format!("{p}.1"), "text": "它睡了。"}),
    )
    .unwrap();
    assert_eq!(v["text"], "猫坐着。它睡了。很暖和。");
}

#[test]
fn whole_text_for_a_run_is_the_fallback_kept_as_written() {
    let d = doc();
    let p = &d.blocks[1].id;
    let v = resolve(
        &d,
        json!({"action": "replace", "block": p, "text": "Le chat dormait."}),
    )
    .unwrap();
    assert_eq!(v["text"], "Le chat dormait.");
    assert!(v.get(HUNKS_KEY).is_none());
}

#[test]
fn what_names_no_place_is_refused_with_how_to_fix_it() {
    let d = doc();
    let p = &d.blocks[1].id;
    let pic = &d.blocks[3].id;
    let cases = [
        json!({"action": "replace", "block": format!("{p}.9"), "text": "x"}),
        json!({"action": "replace", "block": "zzzz", "text": "x"}),
        json!({"action": "replace", "block": p, "anchor": "warm", "text": "hot"}),
        json!({"action": "replace", "block": p, "sentences": []}),
        json!({"action": "replace", "block": p, "sentences": [{"id": format!("{p}.2"), "text": "a"}, {"id": format!("{p}.2"), "text": "b"}]}),
        json!({"action": "replace", "block": p, "sentences": [{"id": format!("{p}.2"), "text": "[#abcd.3] Copied."}]}),
        json!({"action": "replace", "block": p, "last_block": pic, "sentences": [{"id": pic, "text": "![Dog](dog.png)"}]}),
        // A sentence outside the run it names.
        json!({"action": "replace", "block": p, "sentences": [{"id": d.blocks[2].id, "text": "x"}]}),
    ];
    for args in cases {
        assert!(resolve(&d, args.clone()).is_err(), "{args}");
    }
}

#[test]
fn a_sentence_taken_out_at_a_block_end_keeps_the_break() {
    let d = doc();
    let (p, q) = (&d.blocks[1].id, &d.blocks[2].id);
    let v = resolve(
        &d,
        json!({"action": "replace", "block": p, "last_block": q, "sentences": [
            {"id": format!("{p}.3"), "text": ""},
        ]}),
    )
    .unwrap();
    assert_eq!(
        v["text"],
        "The cat sat. It was warm. \n\nA second paragraph here."
    );
}

#[test]
fn in_a_list_a_blocks_own_id_is_its_first_sentence_as_shown() {
    // The document shows `[#p] The cat sat. [#p.2] It was warm.`: a model
    // listing each sentence names the first by the block's id.
    let d = doc();
    let p = &d.blocks[1].id;
    let v = resolve(
        &d,
        json!({"action": "replace", "block": p, "sentences": [
            {"id": p, "text": "The cat sat down."},
            {"id": format!("{p}.2"), "text": "It was hot."},
        ]}),
    )
    .unwrap();
    assert_eq!(v["text"], "The cat sat down. It was hot. Then it slept.");
}

#[test]
fn a_list_sent_as_json_text_is_read_as_the_list() {
    let d = doc();
    let p = &d.blocks[1].id;
    let list = json!([{"id": format!("{p}.3"), "text": "It slept."}]).to_string();
    let v = resolve(
        &d,
        json!({"action": "replace", "block": p, "sentences": list}),
    )
    .unwrap();
    assert_eq!(v["text"], "The cat sat. It was warm. It slept.");
}

#[test]
fn a_change_of_several_sentences_carries_them_as_they_were_cut() {
    let d = doc();
    let p = &d.blocks[1].id;
    let v = resolve(
        &d,
        json!({"action": "replace", "block": p, "sentences": [
            {"id": p, "text": "The cat slept."}]}),
    )
    .unwrap();
    // One sentence: no parts. The whole block by a block id on its own:
    let one = v[HUNKS_KEY][0].clone();
    assert!(one.get("parts").is_none(), "{one}");
    let v = resolve(
        &d,
        json!({"action": "replace", "block": format!("{p}.1"), "last_block": format!("{p}.3"), "text": "All of it."}),
    )
    .unwrap();
    let change = v[HUNKS_KEY]
        .as_array()
        .unwrap()
        .iter()
        .find(|h| h["kind"] == "change")
        .unwrap()
        .clone();
    assert_eq!(
        change["parts"],
        json!(["The cat sat. ", "It was warm. ", "Then it slept."])
    );
}
