use super::*;
use serde_json::json;

fn doc() -> Document {
    Document::from_markdown("# T\n\nThe cat sat. It was warm. Then it slept.\n\nA second one.")
}

/// The events an item's arguments give, fed `chunk` characters at a time.
fn stream(document: &Document, args: &serde_json::Value, chunk: usize) -> Vec<StreamEvent> {
    stream_raw(document, &args.to_string(), chunk)
}

/// `stream` of arguments as written, their keys in that order.
fn stream_raw(document: &Document, args: &str, chunk: usize) -> Vec<StreamEvent> {
    let drafts = DraftStream::new(document);
    let sent = std::sync::Mutex::new(Vec::new());
    let send = |e: StreamEvent| sent.lock().unwrap().push(e);
    drafts.feed(
        ProviderEvent::ToolStart {
            call_id: "c#0",
            name: tools::PROPOSE_EDIT_TOOL_NAME,
        },
        &send,
        &|_| {},
    );
    let json: Vec<char> = args.chars().collect();
    for piece in json.chunks(chunk) {
        let delta: String = piece.iter().collect();
        drafts.feed(
            ProviderEvent::ToolArgs {
                call_id: "c#0",
                delta: &delta,
            },
            &send,
            &|_| {},
        );
    }
    sent.into_inner().unwrap()
}

/// Each op's range and its text joined, in the order they came.
fn ops(events: &[StreamEvent]) -> Vec<(u32, u32, String, bool)> {
    let mut out: Vec<(u32, u32, String, bool)> = Vec::new();
    for e in events {
        if let StreamEvent::EditOp {
            index,
            from,
            to,
            delta,
            done,
            ..
        } = e
        {
            let i = *index as usize;
            if out.len() <= i {
                out.push((*from, *to, String::new(), false));
            }
            out[i].2.push_str(delta);
            out[i].3 |= done;
        }
    }
    out
}

#[test]
fn an_edit_by_sentences_says_where_each_sentence_goes_before_its_text() {
    let d = doc();
    let (p, q) = (d.blocks[1].id.clone(), d.blocks[2].id.clone());
    let args = json!({"action": "replace", "block": p, "last_block": q, "sentences": [
        {"id": format!("{p}.2"), "text": "It was very \"warm\"."},
        {"id": q, "text": "A second, shorter one."},
    ], "reason": "Tighter."});
    for chunk in [1, 3, 7, 200] {
        let events = stream(&d, &args, chunk);
        let StreamEvent::EditPlace {
            units,
            anchor,
            action,
            ..
        } = &events[0]
        else {
            panic!("placed first: {chunk}");
        };
        assert_eq!(action, "replace");
        assert_eq!(
            units.as_deref().unwrap(),
            [
                "The cat sat. ",
                "It was warm. ",
                "Then it slept.\n\n",
                "A second one."
            ]
        );
        assert_eq!(
            anchor.as_deref(),
            Some(units.as_ref().unwrap().concat().as_str())
        );
        assert_eq!(
            ops(&events),
            [
                (1, 2, "It was very \"warm\".".into(), true),
                (3, 4, "A second, shorter one.".into(), true),
            ],
            "{chunk}"
        );
        assert!(matches!(events.last(), Some(StreamEvent::EditDone { .. })));
    }
}

#[test]
fn a_sentence_named_by_block_streams_as_one_op_where_it_goes() {
    let d = doc();
    let p = d.blocks[1].id.clone();
    let after = stream(
        &d,
        &json!({"action": "insert_after", "block": format!("{p}.1"), "text": "Purring."}),
        4,
    );
    assert_eq!(ops(&after), [(1, 1, "Purring.".into(), true)]);
    let replace = stream(
        &d,
        &json!({"action": "replace", "block": format!("{p}.3"), "text": "It slept."}),
        4,
    );
    assert_eq!(ops(&replace), [(2, 3, "It slept.".into(), true)]);
}

#[test]
fn whole_text_streams_as_text_once_its_run_is_known() {
    let d = doc();
    let p = d.blocks[1].id.clone();
    let events = stream(
        &d,
        &json!({"action": "replace", "block": p, "text": "Le chat."}),
        2,
    );
    let StreamEvent::EditPlace { units, block, .. } = &events[0] else {
        panic!("placed first");
    };
    assert!(units.is_none());
    assert_eq!(block.as_deref(), Some(p.as_str()));
    let text: String = events
        .iter()
        .filter_map(|e| match e {
            StreamEvent::EditText { delta, .. } => Some(delta.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(text, "Le chat.");
}

#[test]
fn an_id_that_names_nothing_places_nothing() {
    let d = doc();
    let events = stream(
        &d,
        &json!({"action": "replace", "block": "zzzz", "text": "x"}),
        3,
    );
    assert!(events.is_empty(), "{}", events.len());
}

/// The hunks the stream last sent for an item.
fn streamed_hunks(events: &[StreamEvent]) -> Option<Vec<crate::ai::doc_blocks::edit::Hunk>> {
    events.iter().rev().find_map(|e| match e {
        StreamEvent::EditHunks { hunks, .. } => Some(hunks.clone()),
        _ => None,
    })
}

/// What the finished call resolves to: its hunks.
fn resolved_hunks(document: &Document, args: &serde_json::Value) -> serde_json::Value {
    let v = crate::ai::doc_blocks::edit::resolve_edit(document, args.as_object().unwrap().clone())
        .unwrap();
    v[crate::ai::doc_blocks::edit::HUNKS_KEY].clone()
}

#[test]
fn what_streams_and_what_a_stop_keeps_is_composed_as_the_finished_call() {
    let d = Document::from_markdown(
        "# T\n\nThe cat sat. It was warm. Then it slept.\n\nA second one. And more.",
    );
    let (p, q) = (d.blocks[1].id.clone(), d.blocks[2].id.clone());
    let cases = [
        // The last sentence of a paragraph taken out: the block break stays.
        json!({"action": "replace", "block": p, "last_block": q, "sentences": [
            {"id": format!("{p}.3"), "text": ""}]}),
        // After a paragraph's last sentence: in that paragraph.
        json!({"action": "insert_after", "block": format!("{p}.3"), "text": "Purring."}),
        // After the run's last sentence and before its first: joined by a space.
        json!({"action": "insert_after", "block": format!("{q}.2"), "text": "The end."}),
        json!({"action": "insert_before", "block": format!("{p}.1"), "text": "Look."}),
        // Listed out of order: composed in document order.
        json!({"action": "replace", "block": p, "sentences": [
            {"id": format!("{p}.3"), "text": "It slept."},
            {"id": format!("{p}.2"), "text": "It was hot."}]}),
    ];
    for args in cases {
        let events = stream(&d, &args, 5);
        let streamed = streamed_hunks(&events)
            .unwrap_or_else(|| panic!("hunks streamed {args} {}", events.len()));
        assert_eq!(
            serde_json::to_value(&streamed).unwrap(),
            resolved_hunks(&d, &args),
            "{args}"
        );
    }
}

#[test]
fn sentences_written_before_their_block_still_stream() {
    let d = doc();
    let p = d.blocks[1].id.clone();
    let args = format!(
        r#"{{"sentences": [{{"id": "{p}.2", "text": "It was hot."}}], "action": "replace", "block": "{p}"}}"#
    );
    for chunk in [1, 4, 300] {
        let events = stream_raw(&d, &args, chunk);
        assert!(matches!(
            &events[0],
            StreamEvent::EditPlace { units: Some(_), .. }
        ));
        assert_eq!(
            ops(&events),
            [(1, 2, "It was hot.".into(), true)],
            "{chunk}"
        );
        assert!(streamed_hunks(&events).is_some(), "{chunk}");
    }
}
