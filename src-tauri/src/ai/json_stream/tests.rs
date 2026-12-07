use super::*;
use serde_json::Value;

/// Every string value in `json`, whole, with its path: fed in fragments
/// cut at each of `cuts` (character counts).
fn strings(json: &str, cuts: &[usize]) -> Vec<(Vec<Step>, String)> {
    let chars: Vec<char> = json.chars().collect();
    let mut stream = JsonStream::default();
    let mut out: Vec<(Vec<Step>, String)> = Vec::new();
    let mut open: Option<(Vec<Step>, String)> = None;
    let mut from = 0;
    for &to in cuts.iter().chain(std::iter::once(&chars.len())) {
        let fragment: String = chars[from..to.max(from)].iter().collect();
        from = to.max(from);
        for piece in stream.push(&fragment) {
            let (path, mut text) = open
                .take()
                .filter(|(p, _)| *p == piece.path)
                .unwrap_or((piece.path.clone(), String::new()));
            text.push_str(&piece.text);
            if piece.done {
                out.push((path, text));
            } else {
                open = Some((path, text));
            }
        }
    }
    out
}

/// What serde reads: every string value, with its path.
fn serde_strings(value: &Value, path: &mut Vec<Step>, out: &mut Vec<(Vec<Step>, String)>) {
    match value {
        Value::String(s) => out.push((path.clone(), s.clone())),
        Value::Array(items) => {
            for (i, item) in items.iter().enumerate() {
                path.push(Step::Index(i));
                serde_strings(item, path, out);
                path.pop();
            }
        }
        Value::Object(map) => {
            for (k, v) in map {
                path.push(Step::Key(k.clone()));
                serde_strings(v, path, out);
                path.pop();
            }
        }
        _ => {}
    }
}

const DOCS: &[&str] = &[
    r#"{"note": "markdown", "markdown": "Body"}"#,
    r#"{"meta": {"markdown": "inner"}, "markdown": "Body \"quoted\" é"}"#,
    r#"{"thesis":"title","sections":[{"title":"A","keyPoints":["title","thesis"],"targetWords":700,"figures":[]},{"title":"B \u00e9 \ud83d\ude00","evidence":["n1"],"ok":true,"none":null,"n":-1.5e3}]}"#,
    r#" { "a" : [ [ "x" , "y" ] , { } , [ ] , "z" ] , "b" : "back\\slash\/ \t tab \r\n" } "#,
    r#"{"k": "a \"title\": \"x\" b", "title": "real"}"#,
    r#"["top", "level"]"#,
];

#[test]
fn whole_json_is_read_as_serde_reads_it() {
    for doc in DOCS {
        let mut want = Vec::new();
        serde_strings(
            &serde_json::from_str(doc).unwrap(),
            &mut Vec::new(),
            &mut want,
        );
        let mut got = strings(doc, &[]);
        // serde_json's map is sorted; the stream's order is the text's.
        got.sort_by(|a, b| format!("{:?}", a.0).cmp(&format!("{:?}", b.0)));
        want.sort_by(|a, b| format!("{:?}", a.0).cmp(&format!("{:?}", b.0)));
        assert_eq!(got, want, "{doc}");
    }
}

#[test]
fn a_fragment_may_end_anywhere() {
    for doc in DOCS {
        let whole = strings(doc, &[]);
        let n = doc.chars().count();
        for cut in 0..=n {
            assert_eq!(strings(doc, &[cut]), whole, "{doc} cut at {cut}");
        }
        // One character at a time.
        let every: Vec<usize> = (1..n).collect();
        assert_eq!(strings(doc, &every), whole, "{doc} char by char");
    }
}

#[test]
fn a_value_that_spells_the_key_is_not_the_key() {
    // A substring search for "markdown" finds the note's value first.
    let mut stream = JsonStream::default();
    let markdown: String = stream
        .push(r#"{"note": "markdown", "markdown": "Bo"#)
        .into_iter()
        .filter(|p| p.at(&[Pat::Key("markdown")]))
        .map(|p| p.text)
        .collect();
    assert_eq!(markdown, "Bo");
    // A nested key of the same name is somewhere else.
    let mut stream = JsonStream::default();
    let top: Vec<Piece> = stream
        .push(r#"{"meta": {"markdown": "inner"}, "markdown": "top"}"#)
        .into_iter()
        .filter(|p| p.at(&[Pat::Key("markdown")]))
        .collect();
    assert_eq!(top.len(), 1);
    assert_eq!(top[0].text, "top");
}

#[test]
fn a_string_still_arriving_is_reported_as_far_as_it_has_come() {
    let mut stream = JsonStream::default();
    let first = stream.push(r#"{"markdown": "Line one\nsays \"hi\" \u00"#);
    assert_eq!(
        first,
        vec![Piece {
            path: vec![Step::Key("markdown".into())],
            text: "Line one\nsays \"hi\" ".into(),
            done: false
        }]
    );
    // The cut escape waits for the rest; a high surrogate for its low half.
    assert_eq!(stream.push("e9 \\ud83d")[0].text, "é ");
    assert_eq!(
        stream.push("\\ude00\"")[0],
        Piece {
            path: vec![Step::Key("markdown".into())],
            text: "😀".into(),
            done: true
        }
    );
}

#[test]
fn broken_escapes_are_left_out_and_what_follows_is_read() {
    let text = |doc: &str| {
        strings(doc, &[])
            .into_iter()
            .map(|(_, t)| t)
            .collect::<String>()
    };
    assert_eq!(text(r#"["a\ud83d b"]"#), "a b");
    assert_eq!(text(r#"["a\ud83d\u0041"]"#), "aA");
    assert_eq!(text(r#"["x\uZZ"]"#), "xZZ");
}

#[test]
fn broken_json_stops_the_reading() {
    let mut stream = JsonStream::default();
    assert!(stream.push(r#"{"a" "b": "c"}"#).is_empty());
    assert!(stream.push(r#", "d": "e"}"#).is_empty());
    // After the top value, nothing more is read.
    let mut stream = JsonStream::default();
    assert_eq!(stream.push(r#"{"a": "b"} {"a": "c"}"#).len(), 1);
}
