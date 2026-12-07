use super::*;
use std::fs;

fn folder_with(files: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, text) in files {
        let path = dir.path().join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
    fs::create_dir_all(dir.path().join("notes")).unwrap();
    dir
}

fn value<T: Clone>(s: &Option<Setting<T>>) -> Option<T> {
    s.as_ref().map(|s| s.value.clone())
}

/// Another app's settings, as offered: they don't apply by themselves.
fn detected(c: &Conventions) -> Conventions {
    assert!(c.link_style.is_none() && c.attachments.is_none());
    *c.detected.clone().expect("offered")
}

#[test]
fn reads_an_obsidian_vault_and_its_defaults() {
    let dir = folder_with(&[(
        ".obsidian/app.json",
        r#"{"useMarkdownLinks":true,"newLinkFormat":"relative","strictLineBreaks":true,"alwaysUpdateLinks":false,"userIgnoreFilters":["Archive/"]}"#,
    )]);
    let found = of_folder(&dir.path().join("notes"));
    assert_eq!(found.sources[0].app, "obsidian");
    assert_eq!(found.notes_root(), Some(dir.path().to_path_buf()));
    let c = detected(&found);
    assert_eq!(value(&c.link_style).as_deref(), Some("markdown"));
    assert_eq!(value(&c.link_path).as_deref(), Some("relative"));
    assert_eq!(value(&c.soft_breaks), Some(false));
    assert_eq!(value(&c.update_links).as_deref(), Some("ask"));
    assert_eq!(c.ignore, vec!["Archive/"]);

    let plain = folder_with(&[(".obsidian/app.json", "not json")]);
    let c = detected(&of_folder(&plain.path().join("notes")));
    assert_eq!(value(&c.link_style).as_deref(), Some("wiki"));
    assert_eq!(value(&c.soft_breaks), Some(true));
    assert_eq!(value(&c.update_links).as_deref(), Some("always"));
}

#[test]
fn reads_templates_and_daily_notes_with_their_plugins_as_fallback() {
    let dir = folder_with(&[
        (".obsidian/app.json", "{}"),
        (
            ".obsidian/plugins/templater-obsidian/data.json",
            r#"{"templates_folder":"Meta/Templates"}"#,
        ),
        (
            ".obsidian/daily-notes.json",
            r#"{"folder":"Journal","format":"YYYY/MM-DD","template":"Meta/Day"}"#,
        ),
    ]);
    let root = dir.path();
    let c = detected(&of_folder(root));
    assert_eq!(
        value(&c.templates),
        Some(root.join("Meta/Templates").to_string_lossy().into_owned())
    );
    let daily = value(&c.daily).unwrap();
    assert_eq!(daily.folder, root.join("Journal").to_string_lossy());
    assert_eq!(daily.format, "YYYY/MM-DD");
    assert_eq!(
        daily.template.as_deref(),
        Some(&*root.join("Meta/Day.md").to_string_lossy())
    );
}

#[test]
fn reads_template_formats_and_periodic_notes_and_puts_unset_daily_notes_at_the_top() {
    let dir = folder_with(&[
        (".obsidian/app.json", "{}"),
        (
            ".obsidian/templates.json",
            r#"{"folder":"T","dateFormat":"DD.MM.YYYY","timeFormat":""}"#,
        ),
        (
            ".obsidian/plugins/periodic-notes/data.json",
            r#"{"weekly":{"enabled":true,"folder":"Weeks"},"monthly":{"enabled":false,"folder":"M"}}"#,
        ),
    ]);
    let root = dir.path();
    let c = detected(&of_folder(root));
    let formats = value(&c.template_formats).unwrap();
    assert_eq!(formats.date.as_deref(), Some("DD.MM.YYYY"));
    assert_eq!(formats.time, None);
    let weekly = value(&c.weekly).unwrap();
    assert_eq!(weekly.folder, root.join("Weeks").to_string_lossy());
    assert_eq!(weekly.format, "gggg-[W]ww");
    assert!(c.monthly.is_none());
    // No daily-notes.json: Obsidian's own default, the vault's top.
    let daily = value(&c.daily).unwrap();
    assert_eq!(daily.folder, root.to_string_lossy());
    assert_eq!(daily.format, "YYYY-MM-DD");
}

#[test]
fn reads_logseq_foam_and_our_own_settings() {
    // A Logseq graph is found, its links resolved from it; its settings are
    // a plugin's to read.
    let logseq = folder_with(&[("logseq/config.edn", "{:journals-directory \"days\"}")]);
    let found = of_folder(&logseq.path().join("notes"));
    assert_eq!(found.sources[0].app, "logseq");
    assert!(found.detected.is_none());
    assert_eq!(found.notes_root().as_deref(), Some(logseq.path()));

    let foam = folder_with(&[(
        ".vscode/settings.json",
        "{ // Foam\n \"foam.completion.linkFormat\": \"link\",\n \"markdown.preview.breaks\": true, }",
    )]);
    let found = of_folder(foam.path());
    assert_eq!(found.sources[0].app, "foam");
    let c = detected(&found);
    assert_eq!(value(&c.link_style).as_deref(), Some("markdown"));
    assert_eq!(value(&c.soft_breaks), Some(true));

    // The project's own settings apply; once answered, nothing is offered.
    let ours = folder_with(&[
        (".obsidian/app.json", "{}"),
        (
            ".textus/settings.json",
            r#"{"conventions":{"linkStyle":"markdown","attachments":"./img","detected":"followed"}}"#,
        ),
    ]);
    let c = of_folder(ours.path());
    assert_eq!(value(&c.link_style).as_deref(), Some("markdown"));
    assert_eq!(value(&c.link_path), None);
    assert_eq!(value(&c.attachments).as_deref(), Some("./img"));
    assert!(c.detected.is_none());
}

#[test]
fn reads_the_project_settings_file_with_comments_and_flags_a_broken_one() {
    let read = |files: &[(&str, &str)]| {
        let dir = folder_with(files);
        let root = dir.path().to_string_lossy().to_string();
        tokio::runtime::Runtime::new()
            .unwrap()
            .block_on(project_settings_read(root))
    };
    assert_eq!(read(&[]), serde_json::json!({}));
    assert_eq!(
        read(&[(".textus/settings.json", "\n")]),
        serde_json::json!({})
    );
    assert_eq!(
        read(&[(".textus/settings.json", "\u{feff}")]),
        serde_json::json!({})
    );
    assert_eq!(
        read(&[(".textus/settings.json", "{ // mine\n \"a\": 1, }")]),
        serde_json::json!({ "a": 1 })
    );
    // Null, not {}: a write would otherwise replace the file's keys.
    assert_eq!(
        read(&[(".textus/settings.json", "{ oops")]),
        serde_json::Value::Null
    );
}

#[test]
fn the_nearest_folder_decides_and_sites_say_where_slash_points() {
    let site = folder_with(&[
        ("mkdocs.yml", "site_name: x\ndocs_dir: pages\n"),
        (".git/HEAD", "x"),
    ]);
    let c = of_folder(&site.path().join("notes"));
    assert_eq!(
        value(&c.link_root),
        Some(site.path().join("pages").to_string_lossy().into_owned())
    );
    let hugo = folder_with(&[("hugo.toml", "baseURL = 'x'\n")]);
    assert!(value(&of_folder(hugo.path()).link_root)
        .unwrap()
        .ends_with("static"));
    // A vault inside a repository: the vault writes links, git keeps "/".
    let repo = folder_with(&[(".git/HEAD", "x"), ("notes/.obsidian/app.json", "{}")]);
    let c = of_folder(&repo.path().join("notes"));
    assert_eq!(c.notes_root(), Some(repo.path().join("notes")));
    assert_eq!(
        value(&c.link_root),
        Some(repo.path().to_string_lossy().into_owned())
    );
}

#[test]
fn puts_pictures_where_the_folder_keeps_attachments() {
    let conventions =
        |attachments: &str| format!(r#"{{"conventions":{{"attachments":"{attachments}"}}}}"#);
    let cases = [
        ("/", "", "../"),
        ("./", "notes", ""),
        ("./att", "notes/att", "att/"),
        ("Files/img", "Files/img", "../Files/img/"),
    ];
    for (setting, dir, prefix) in cases {
        let vault = folder_with(&[(".textus/settings.json", &conventions(setting))]);
        let doc = vault.path().join("notes/a.md");
        fs::write(&doc, "x").unwrap();
        let (folder, _) = attachment_folder(&doc).unwrap();
        assert_eq!(
            folder.dir,
            vault.path().join(dir).components().collect::<PathBuf>()
        );
        assert_eq!(folder.src("p.png"), format!("{prefix}p.png"), "{setting}");
    }
    let escapes = folder_with(&[(".textus/settings.json", &conventions("../out"))]);
    let doc = escapes.path().join("notes/a.md");
    fs::write(&doc, "x").unwrap();
    assert!(attachment_folder(&doc).is_none());
}

#[test]
fn follows_typora_copy_images_to_before_the_vault() {
    let vault = folder_with(&[(".obsidian/app.json", "{}")]);
    let doc = vault.path().join("notes/My Doc.md");
    fs::write(
        &doc,
        "---\r\ntitle: x\r\ntypora-copy-images-to: '../img/${filename}.assets'\r\n---\r\nbody",
    )
    .unwrap();
    // The document's own setting applies without asking.
    let (folder, c) = attachment_folder(&doc).unwrap();
    assert_eq!(c.attachments.unwrap().app, "typora");
    assert_eq!(folder.dir, vault.path().join("img/My Doc.assets"));
    assert_eq!(folder.src("p.png"), "../img/My%20Doc.assets/p.png");
    let outside = tempfile::tempdir().unwrap();
    let plain = outside.path().join("a.md");
    fs::write(&plain, "no front matter\ntypora-copy-images-to: x").unwrap();
    assert!(attachment_folder(&plain).is_none());
}

#[test]
fn writes_an_embed_in_the_folders_link_form() {
    let vault = folder_with(&[(
        ".textus/settings.json",
        r#"{"conventions":{"linkStyle":"wiki","linkPath":"shortest"}}"#,
    )]);
    let doc = vault.path().join("notes/a.md");
    let file = vault.path().join("img/p.png");
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(&file, "x").unwrap();
    let mut c = of_folder(&vault.path().join("notes"));
    assert_eq!(wiki_embed(&c, &doc, &file).as_deref(), Some("![[p.png]]"));
    c.link_path.as_mut().unwrap().value = "relative".into();
    assert_eq!(
        wiki_embed(&c, &doc, &file).as_deref(),
        Some("![[../img/p.png]]")
    );
    c.link_path.as_mut().unwrap().value = "absolute".into();
    assert_eq!(
        wiki_embed(&c, &doc, &file).as_deref(),
        Some("![[img/p.png]]")
    );
    c.link_style.as_mut().unwrap().value = "markdown".into();
    assert_eq!(wiki_embed(&c, &doc, &file), None);
}

#[test]
fn never_writes_a_settings_file() {
    let dir = folder_with(&[
        (".obsidian/app.json", "{}"),
        ("logseq/config.edn", "{}"),
        (".vscode/settings.json", "{}"),
        (".textus/settings.json", "{}"),
    ]);
    let files = [
        ".obsidian/app.json",
        "logseq/config.edn",
        ".vscode/settings.json",
        ".textus/settings.json",
    ];
    let stamps = |d: &Path| files.map(|f| fs::metadata(d.join(f)).unwrap().modified().unwrap());
    let before = stamps(dir.path());
    let _ = of_folder(&dir.path().join("notes"));
    assert_eq!(stamps(dir.path()), before);
}

#[test]
fn a_plugins_reader_is_handed_its_marker_and_its_answer_offered() {
    use super::plugin_readers::{answer, pending, set_readers, Found, FoundNotes, PluginReader};
    let dir = folder_with(&[("zettel/zettel.cfg", "days=journal")]);
    let reader = |app: &str, marker: &str| PluginReader {
        app: app.into(),
        marker: marker.into(),
        notes: true,
    };
    set_readers(
        "test-readers",
        vec![
            reader("example.zettel#zettel", "zettel/zettel.cfg"),
            // A core app's name, or a marker out of the folder, is refused.
            reader("obsidian", "zettel/zettel.cfg"),
            reader("example.out#out", "../zettel.cfg"),
        ],
    );
    let notes = dir.path().join("notes");
    let asked = pending(&notes);
    assert_eq!(asked.len(), 1);
    assert_eq!(asked[0].app, "example.zettel#zettel");
    assert_eq!(asked[0].text, "days=journal");
    // Found before it answers, its links resolved from it.
    let before = of_folder(&notes);
    assert_eq!(before.sources[0].app, "example.zettel#zettel");
    assert_eq!(before.notes_root().as_deref(), Some(dir.path()));
    assert!(before.detected.is_none());

    answer(
        "example.zettel#zettel",
        dir.path(),
        "days=journal",
        Some(Found {
            link_style: Some("wiki".into()),
            link_path: Some("sideways".into()),
            attachments: Some("../outside".into()),
            templates: Some("../../etc".into()),
            daily: Some(FoundNotes {
                folder: "journal".into(),
                format: "YYYY-MM-DD".into(),
                template: None,
            }),
            ..Default::default()
        }),
    );
    assert!(pending(&notes).is_empty());
    let after = of_folder(&notes);
    // Offered, never applied by itself; what leaves the folder is dropped.
    assert!(after.link_style.is_none());
    let c = detected(&after);
    assert_eq!(value(&c.link_style).as_deref(), Some("wiki"));
    assert!(c.link_path.is_none() && c.attachments.is_none() && c.templates.is_none());
    let daily = value(&c.daily).unwrap();
    assert_eq!(Path::new(&daily.folder), dir.path().join("journal"));
    assert_eq!(c.link_style.unwrap().root, dir.path().to_string_lossy());

    // Its marker edited: asked again.
    fs::write(dir.path().join("zettel/zettel.cfg"), "days=daily").unwrap();
    assert_eq!(pending(&notes).len(), 1);
    set_readers("test-readers", vec![]);
    assert!(pending(&notes).is_empty());
}

/// A folder's answer is kept until a file where its settings can be
/// changes: in it or above it, or in an app's hidden folder there.
#[test]
fn a_folders_answer_goes_when_a_file_its_settings_can_be_in_changes() {
    let kept = |dir: &str| (PathBuf::from(dir), Conventions::default());
    let mut map = HashMap::from([kept("/v"), kept("/v/notes"), kept("/w")]);
    let answers = |map: &HashMap<PathBuf, Conventions>| {
        let mut dirs: Vec<PathBuf> = map.keys().cloned().collect();
        dirs.sort();
        dirs
    };
    forget_in(&mut map, Path::new("/v/notes/a.md"));
    assert_eq!(answers(&map), [PathBuf::from("/v"), PathBuf::from("/w")]);
    forget_in(&mut map, &Path::new("/v/.obsidian").join("app.json"));
    assert_eq!(answers(&map), [PathBuf::from("/w")]);
}
