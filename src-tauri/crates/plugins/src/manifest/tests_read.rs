//! What reading a manifest gives the window, part by part, and what it
//! refuses (the window's own tests held these before it was read here).

use super::read_value;
use super::types::*;
use serde_json::{json, Value};

fn base() -> Value {
    json!({
        "id": "catvinci.example",
        "name": "Example",
        "version": "1.0.0",
        "publisher": "catvinci",
        "engines": { "textus": "^1.3.0" }
    })
}

/// `base` with `extra`'s fields.
fn read(extra: Value) -> Result<PluginManifest, String> {
    let mut m = base();
    for (k, v) in extra.as_object().unwrap() {
        m[k] = v.clone();
    }
    read_value(&m)
}

fn contributes(c: Value) -> Result<Contributes, String> {
    read(json!({ "contributes": c })).map(|m| m.contributes)
}

/// The error, which must contain `part`.
#[track_caller]
fn refused<T: std::fmt::Debug>(got: Result<T, String>, part: &str) {
    let err = got.expect_err("refused");
    assert!(err.contains(part), "{err:?} lacks {part:?}");
}

/// What the window gets, as JSON.
fn sent<T: serde::Serialize>(value: &T) -> Value {
    serde_json::to_value(value).unwrap()
}

#[test]
fn reads_what_a_plugin_adds() {
    let m = read(json!({
        "main": "host.js",
        "permissions": ["files.read", "network:api.zotero.org"],
        "contributes": {
            "commands": [{ "command": "catvinci.example.hello", "title": "%hello%" }],
            "keybindings": [{ "command": "catvinci.example.hello", "key": "Mod+Shift+H" }],
            "menus": { "editor/context": [{ "command": "catvinci.example.hello" }] },
            "customEditors": [{
                "viewType": "catvinci.example.pdf", "displayName": "PDF",
                "filenamePatterns": ["*.PDF"]
            }],
            "settings": [{
                "key": "zoom", "type": "enum", "default": "fit", "title": "Zoom",
                "options": [{ "value": "fit", "label": "Fit" }, { "value": "100", "label": "100%" }]
            }]
        },
        "l10n": { "en": { "hello": "Say hello" } }
    }))
    .unwrap();
    assert_eq!(m.main, Some(vec!["host.js".to_string()]));
    assert_eq!(m.contributes.keybindings[0].key, "mod+shift+h");
    assert_eq!(
        sent(&m.contributes.custom_editors[0]),
        json!({
            "viewType": "catvinci.example.pdf", "displayName": "PDF",
            "filenamePatterns": ["*.pdf"], "frontMatter": [], "priority": "default"
        })
    );
    assert_eq!(
        sent(&m.contributes.menus),
        json!({ "editor/context": [{ "command": "catvinci.example.hello" }] })
    );
    // An editor may claim Markdown by its front matter alone, not by nothing.
    let board = |editor: Value| {
        let mut e = json!({ "viewType": "catvinci.example.board", "displayName": "B" });
        for (k, v) in editor.as_object().unwrap() {
            e[k] = v.clone();
        }
        contributes(json!({ "customEditors": [e] }))
    };
    let fm = board(json!({ "frontMatter": ["kanban-plugin"] })).unwrap();
    assert!(fm.custom_editors[0].filename_patterns.is_empty());
    refused(board(json!({})), "filenamePatterns");
}

#[test]
fn reads_files_as_documents_text_and_folders() {
    let types =
        |v: Value| contributes(json!({ "documentTypes": v })).map(|c| sent(&c.document_types));
    assert_eq!(
        types(json!([
            { "extensions": [".QMD"] },
            { "extensions": ["rmd"], "keep": { "blockStarts": [":::"], "braces": true } }
        ]))
        .unwrap(),
        json!([
            { "extensions": ["qmd"], "keep": null },
            { "extensions": ["rmd"], "keep": { "blockStarts": [":::"], "braces": true, "jsx": false } }
        ])
    );
    refused(types(json!([{ "extensions": ["md"] }])), "Textus's own");
    refused(types(json!([{ "extensions": [] }])), "empty");
    refused(
        types(json!([{ "extensions": ["q"], "keep": { "braces": "yes" } }])),
        "true or false",
    );
    let folders =
        |v: Value| contributes(json!({ "folderDocuments": v })).map(|c| sent(&c.folder_documents));
    assert_eq!(
        folders(json!([{ "extension": ".TextBundle", "documents": ["text.md"] }])).unwrap(),
        json!([{ "extension": "textbundle", "documents": ["text.md"] }])
    );
    refused(
        folders(json!([{ "extension": "textbundle", "documents": ["../x.md"] }])),
        "file name",
    );
    refused(
        folders(json!([{ "extension": "textbundle", "documents": [] }])),
        "empty",
    );
    let text_files = |v: Value| contributes(json!({ "textFiles": v })).map(|c| sent(&c.text_files));
    assert_eq!(
        text_files(json!([{ "extensions": [".TeX", "sty"], "language": "LaTeX" }, { "extensions": ["bib"] }])).unwrap(),
        json!([{ "extensions": ["tex", "sty"], "language": "latex" }, { "extensions": ["bib"], "language": null }])
    );
    refused(
        text_files(json!([{ "extensions": ["txt"] }])),
        "Textus's own",
    );
    refused(
        text_files(json!([{ "extensions": ["tex"], "language": "a b" }])),
        "fence's language",
    );
}

#[test]
fn reads_code_languages_and_icon_themes() {
    let languages =
        |v: Value| contributes(json!({ "codeLanguages": v })).map(|c| sent(&c.code_languages));
    assert_eq!(
        languages(
            json!([{ "id": "Cisco", "aliases": ["IOS", "cisco-ios"], "path": "cisco.json" }])
        )
        .unwrap(),
        json!([{ "id": "cisco", "aliases": ["ios", "cisco-ios"], "path": "cisco.json" }])
    );
    refused(
        languages(json!([{ "id": "mermaid", "path": "m.json" }])),
        "Textus itself",
    );
    refused(
        languages(json!([{ "id": "a b", "path": "m.json" }])),
        "fence's language",
    );
    refused(
        languages(json!([{ "id": "x", "path": "../x.json" }])),
        ".json file",
    );
    refused(
        languages(json!([{ "id": "x", "path": "x.js" }])),
        ".json file",
    );
    let themes =
        |v: Value| contributes(json!({ "fileIconThemes": v })).map(|c| sent(&c.file_icon_themes));
    assert_eq!(
        themes(json!([{ "id": "material", "label": "Material", "path": "./icons/theme.json" }]))
            .unwrap(),
        json!([{ "id": "material", "label": "Material", "path": "icons/theme.json" }])
    );
    refused(
        themes(json!([{ "id": "m", "label": "M", "path": "../theme.json" }])),
        "in the plugin",
    );
    refused(
        themes(json!([{ "id": "m", "label": "M", "path": "theme.svg" }])),
        ".json",
    );
    refused(
        themes(json!([{ "id": "Big Theme", "label": "M", "path": "t.json" }])),
        "lowercase",
    );
    refused(
        themes(
            json!([{ "id": "m", "label": "M", "path": "a.json" }, { "id": "m", "label": "N", "path": "b.json" }]),
        ),
        "taken",
    );
}

#[test]
fn refuses_what_would_let_a_plugin_take_anothers_place_or_reach_more() {
    refused(read(json!({ "id": "Example" })), "publisher.name");
    refused(read(json!({ "version": "1" })), "version");
    refused(
        read(json!({ "permissions": ["root"] })),
        "No permission \"root\".",
    );
    refused(
        contributes(json!({ "commands": [{ "command": "other.cmd", "title": "x" }] })),
        "must start with \"catvinci.example.\"",
    );
    refused(
        contributes(json!({ "keybindings": [{ "command": "catvinci.example.x", "key": "a" }] })),
        "not in contributes.commands",
    );
    refused(
        contributes(json!({ "menus": { "window/title": [] } })),
        "no menu",
    );
    // As the window compiles it, unicode: "\-" would throw there and take
    // every plugin's links down with it.
    refused(
        contributes(json!({
            "commands": [{ "command": "catvinci.example.x", "title": "x" }],
            "links": [{ "pattern": "a\\-b", "command": "catvinci.example.x" }]
        })),
        "not a regular expression",
    );
    refused(read(json!({ "engines": {} })), "engines.textus");
    refused(super::read("{nope"), "not JSON");
}

#[test]
fn reads_a_command_that_runs_one_of_textuss_own_and_only_textuss() {
    let runs = |command: &str| {
        contributes(json!({ "commands": [{
            "command": "catvinci.example.h2", "title": "Heading 2",
            "runs": { "command": command, "args": ["h2"] }
        }] }))
    };
    assert_eq!(
        sent(&runs("textus.insertBlock").unwrap().commands[0].runs),
        json!({ "command": "textus.insertBlock", "args": ["h2"] })
    );
    refused(runs("other.plugin.cmd"), "one of Textus's");
}

#[test]
fn reads_completions_links_and_statuses() {
    let c = contributes(json!({ "completions": [
        { "id": "catvinci.example.tex", "where": "math", "pattern": "\\\\[a-z]*" },
        { "id": "catvinci.example.any", "pattern": "@\\w*", "title": "%dates%" },
        { "id": "catvinci.example.look", "where": "code", "pattern": "(?<=\\s)\\w+" }
    ] }))
    .unwrap();
    assert_eq!(
        sent(&c.completions),
        json!([
            { "id": "catvinci.example.tex", "where": "math", "pattern": "\\\\[a-z]*" },
            { "id": "catvinci.example.any", "where": "any", "pattern": "@\\w*", "title": "%dates%" },
            { "id": "catvinci.example.look", "where": "code", "pattern": "(?<=\\s)\\w+" }
        ])
    );
    let bad = |c: Value| contributes(json!({ "completions": [c] }));
    refused(
        bad(json!({ "id": "catvinci.example.x", "pattern": "(" })),
        "not a regular expression",
    );
    refused(
        bad(json!({ "id": "catvinci.example.x", "where": "table", "pattern": "a" })),
        "where",
    );
    refused(
        bad(json!({ "id": "other.x", "pattern": "a" })),
        "must start with",
    );
    let command = json!({ "command": "catvinci.example.open", "title": "Open" });
    let link = |l: Value| contributes(json!({ "commands": [command], "links": [l] }));
    assert_eq!(
        sent(
            &link(json!({ "pattern": "^https?://", "command": "catvinci.example.open" }))
                .unwrap()
                .links
        ),
        json!([{ "pattern": "^https?://", "command": "catvinci.example.open" }])
    );
    refused(
        link(json!({ "pattern": "(", "command": "catvinci.example.open" })),
        "not a regular expression",
    );
    refused(
        link(json!({ "pattern": "a", "command": "catvinci.example.other" })),
        "not in contributes.commands",
    );
    let status = contributes(json!({
        "commands": [command],
        "statusItems": [{ "id": "count", "text": "%words%", "command": "catvinci.example.open" }]
    }))
    .unwrap();
    assert_eq!(
        sent(&status.status_items),
        json!([{ "id": "count", "text": "%words%", "command": "catvinci.example.open" }])
    );
    refused(
        contributes(json!({ "statusItems": [{ "id": "a", "text": "b", "command": "x.y" }] })),
        "not in contributes.commands",
    );
}

#[test]
fn leaves_out_kinds_a_later_textus_knows() {
    let c = contributes(json!({ "suggestFor": ["wikilinks", "a-later-kind"] })).unwrap();
    assert_eq!(sent(&c.suggest_for), json!(["wikilinks"]));
    let m = read(json!({
        "permissions": ["files.read"],
        "contributes": {
            "embeds": [{ "id": "catvinci.example.embed", "targets": ["note", "block", "pdf"] }],
            "hovers": ["document", "later"]
        }
    }))
    .unwrap();
    assert_eq!(
        sent(&m.contributes.embeds),
        json!([{ "id": "catvinci.example.embed", "targets": ["note", "block"] }])
    );
    assert_eq!(sent(&m.contributes.hovers), json!(["document"]));
    // How a page takes the zoom: a known way kept, a later one left out.
    let view = |zoom| json!({ "id": "catvinci.example.v", "title": "V", "zoom": zoom });
    let c = contributes(json!({ "views": [view("page"), view("later")] })).unwrap();
    assert_eq!(sent(&c.views)[0]["zoom"], json!("page"));
    assert_eq!(sent(&c.views)[1].get("zoom"), None);
    let unknown = read(json!({ "category": "a-later-one" })).unwrap();
    assert_eq!(unknown.category, None);
    assert_eq!(
        read(json!({ "category": "notes" }))
            .unwrap()
            .category
            .as_deref(),
        Some("notes")
    );
}

#[test]
fn reads_agents_and_their_own_sign_in() {
    let m = read(json!({
        "permissions": ["agents"],
        "platforms": ["desktop"],
        "contributes": { "agents": [
            { "id": "catvinci.example.qwen", "name": "Qwen", "command": "npx", "signIn": "" },
            { "id": "catvinci.example.codex", "name": "Codex", "command": "npx", "signIn": "chat-gpt" }
        ] }
    }))
    .unwrap();
    let sign_in: Vec<_> = m
        .contributes
        .agents
        .iter()
        .map(|a| a.sign_in.clone())
        .collect();
    assert_eq!(sign_in, [Some(String::new()), Some("chat-gpt".into())]);
}

#[test]
fn runs_everywhere_unless_it_says_or_works_in_the_background() {
    let platforms = |extra: Value| sent(&read(extra).unwrap().platforms);
    assert_eq!(platforms(json!({})), json!(["desktop", "ios"]));
    assert_eq!(
        platforms(json!({ "platforms": ["desktop"] })),
        json!(["desktop"])
    );
    assert_eq!(
        platforms(json!({ "background": "jobs.js" })),
        json!(["desktop"])
    );
    assert_eq!(
        platforms(json!({ "requires": [{ "setting": "runInBackground" }] })),
        json!(["desktop"])
    );
    assert_eq!(
        platforms(
            json!({ "requires": [{ "setting": "runInBackground" }], "platforms": ["desktop", "ios"] })
        ),
        json!(["desktop", "ios"])
    );
    refused(
        read(json!({ "platforms": ["android"] })),
        "No platform \"android\"",
    );
    refused(
        read(json!({ "background": "jobs.js", "platforms": ["desktop", "ios"] })),
        "desktop's only",
    );
    let m = read(json!({ "main": "host.js", "background": "background.js", "permissions": ["notifications", "background"] })).unwrap();
    assert_eq!(m.background.as_deref(), Some("background.js"));
    assert_eq!(read(json!({})).unwrap().background, None);
}

#[test]
fn reads_settings_of_every_kind_and_refuses_wrong_ones() {
    let settings = |s: Value| contributes(json!({ "settings": s })).map(|c| c.settings);
    let read = settings(json!([
        { "key": "on", "type": "boolean", "default": true, "title": "On", "group": "A" },
        { "key": "tint", "type": "color", "default": "#AABBCC", "title": "Tint", "when": "on" },
        { "key": "h", "type": "number", "default": 3, "min": 1, "max": 9, "title": "H" },
        { "key": "words", "type": "list", "default": ["a"], "title": "Words" },
        { "key": "go", "type": "button", "command": "catvinci.example.go", "title": "Go" }
    ]))
    .unwrap();
    assert_eq!(read[0].group.as_deref(), Some("A"));
    assert_eq!(read[1].when.as_deref(), Some("on"));
    assert_eq!((read[2].min, read[2].max), (Some(1.0), Some(9.0)));
    assert_eq!(sent(&read[3].default), json!(["a"]));
    assert_eq!(read[4].command.as_deref(), Some("catvinci.example.go"));
    assert_eq!(read[4].default, None);
    for (setting, part) in [
        (
            json!({ "key": "c", "type": "color", "default": "blue", "title": "C" }),
            "colour",
        ),
        (
            json!({ "key": "l", "type": "list", "default": "a", "title": "L" }),
            "list of strings",
        ),
        (
            json!({ "key": "b", "type": "button", "default": 1, "command": "x", "title": "B" }),
            "left out",
        ),
        (
            json!({ "key": "b", "type": "button", "title": "B" }),
            "command",
        ),
        (
            json!({ "key": "n", "type": "number", "default": 0, "min": 1, "title": "N" }),
            "within",
        ),
        (
            json!({ "key": "w", "type": "string", "default": "", "title": "W", "when": "a ==" }),
            "when",
        ),
        (
            json!({ "key": "w", "type": "string", "default": "", "title": "W", "when": "ghost" }),
            "no setting",
        ),
        (
            json!({ "key": "x", "type": "date", "default": "", "title": "X" }),
            "type",
        ),
    ] {
        refused(settings(json!([setting])), part);
    }
}

#[test]
fn floating_views_stay_small_and_their_own() {
    let views =
        |v: Value| contributes(json!({ "floatingViews": v })).map(|c| sent(&c.floating_views));
    assert_eq!(
        views(json!([
            { "id": "catvinci.example.pet", "title": "Pet" },
            { "id": "catvinci.example.timer", "title": "Timer", "width": 240.4, "height": 96, "place": "desktop" }
        ]))
        .unwrap(),
        json!([
            { "id": "catvinci.example.pet", "title": "Pet", "width": 160, "height": 160, "place": "either" },
            { "id": "catvinci.example.timer", "title": "Timer", "width": 240, "height": 96, "place": "desktop" }
        ])
    );
    refused(
        views(json!([{ "id": "catvinci.example.big", "title": "Big", "width": 900 }])),
        "64 to 480",
    );
    refused(
        views(json!([{ "id": "other.plugin.pet", "title": "Pet" }])),
        "must start with \"catvinci.example.\"",
    );
    refused(
        views(json!([{ "id": "catvinci.example.pet", "title": "Pet", "place": "dock" }])),
        "\"desktop\", \"window\" or \"either\"",
    );
}

/// What the backend reads of the stand-in's cases
/// (src/panels/plugins/store/manifest-read-cases.json), kept in that file for the
/// stand-in's test; out of date, `npm run bindings` writes it.
#[test]
fn the_stand_ins_cases_are_read_as_recorded() {
    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../src/panels/plugins/store/manifest-read-cases.json");
    let raw = std::fs::read_to_string(&path).unwrap();
    let mut file: serde_json::Value = serde_json::from_str(&raw).unwrap();
    let read: Vec<serde_json::Value> = file["cases"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| serde_json::to_value(super::read::read_value(c).unwrap()).unwrap())
        .collect();
    if file.get("read") == Some(&serde_json::json!(read)) {
        return;
    }
    assert!(
        std::env::var_os("TEXTUS_WRITE_BINDINGS").is_some(),
        "src/panels/plugins/store/manifest-read-cases.json is out of date: run `npm run bindings`"
    );
    file["read"] = serde_json::json!(read);
    std::fs::write(&path, serde_json::to_string_pretty(&file).unwrap() + "\n").unwrap();
}
