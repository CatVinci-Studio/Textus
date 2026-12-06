use super::*;

const DOC: &str = "---\ntitle: Plan\ntags: [a]\n---\n# The plan\n\nSee [goals](goals.md#now) and [[Roadmap|the road]].\nTagged #work and #home/kids, not #123 or `#code`.\n\n```\n# not a heading [[nor a link]]\n```\n\n## Tasks\n- [ ] Write it 📅 2026-11-01 #work\n- [x] Read it due:2026-10-01\n* [ ] Third\n";

#[test]
fn reads_what_a_note_holds() {
    let m = parse_document("/r/plan.md", "plan.md", DOC);
    assert_eq!(m.title, "The plan");
    assert_eq!(m.frontmatter.as_deref(), Some("title: Plan\ntags: [a]"));
    assert_eq!(
        m.headings
            .iter()
            .map(|h| (h.level, h.text.as_str(), h.line))
            .collect::<Vec<_>>(),
        vec![(1, "The plan", 4), (2, "Tasks", 13)]
    );
    assert_eq!(m.links.len(), 2);
    assert_eq!(m.links[0].target, "goals.md#now");
    assert!(!m.links[0].wiki);
    assert_eq!(m.links[1].target, "Roadmap");
    assert_eq!(m.links[1].text, "the road");
    assert!(m.links[1].wiki);
    assert_eq!(m.tags, vec!["work", "home/kids"]);
    assert_eq!(m.tasks.len(), 3);
    assert_eq!(m.tasks[0].due.as_deref(), Some("2026-11-01"));
    assert_eq!(m.tasks[0].tags, vec!["work"]);
    assert!(!m.tasks[0].done);
    assert!(m.tasks[1].done);
    assert_eq!(m.tasks[1].due.as_deref(), Some("2026-10-01"));
    assert_eq!(m.tasks[2].line, 16);
    // Handed in by the window (an Android folder), read the same.
    let doc = texts::DocumentText {
        path: "content://t/plan.md".into(),
        rel: "plan.md".into(),
        text: DOC.into(),
    };
    let [read] = &texts::of_texts(&[doc], true)[..] else {
        panic!("one document")
    };
    assert_eq!(read.tags, m.tags);
    assert!(read.blocks.as_ref().is_some_and(|b| !b.is_empty()));
}

#[test]
fn comments_anchors_and_escaped_bars_are_read_as_obsidian_reads_them() {
    let text = "See [a](#intro) and [[Note\\|shown]] #real\n%% [[Hidden]] #secret\nstill hidden [[Gone]] %% [[Kept]]\n- [/] half done\n";
    let m = parse_document("/r/a.md", "a.md", text);
    let targets: Vec<_> = m
        .links
        .iter()
        .map(|l| (l.target.as_str(), l.text.as_str()))
        .collect();
    assert_eq!(
        targets,
        vec![("#intro", "a"), ("Note", "shown"), ("Kept", "Kept")]
    );
    assert_eq!(m.tags, vec!["real"]);
    assert_eq!(m.tasks.len(), 1);
    assert!(m.tasks[0].done);
}

#[test]
fn block_ids_carry_their_line_and_block() {
    let text = "A paragraph ^para1\n\n- one\n- two\n\n^list-2\n";
    let m = parse_document("/r/a.md", "a.md", text);
    let ids: Vec<_> = m
        .block_ids
        .iter()
        .map(|b| (b.id.as_str(), b.line, b.text.as_str()))
        .collect();
    assert_eq!(
        ids,
        vec![("para1", 0, "A paragraph"), ("list-2", 5, "- two")]
    );
}

#[test]
fn a_note_without_a_heading_is_named_after_its_file() {
    let m = parse_document("/r/a/b note.md", "a/b note.md", "Just text.");
    assert_eq!(m.title, "b note");
    assert!(m.frontmatter.is_none());
}

#[test]
fn blocks_carry_their_lines() {
    let blocks = blocks_of("# A\n\nPara one\n\nPara two\n");
    assert_eq!(
        blocks.iter().map(|b| b.line).collect::<Vec<_>>(),
        vec![0, 2, 4]
    );
}

#[test]
fn a_caller_is_sent_only_what_changed_since_it_asked() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("a.md"), "# A").unwrap();
    std::fs::write(dir.path().join("b.md"), "# B").unwrap();
    let index = MetadataIndex::default();
    let ask = |after: Option<u64>| refresh(&index, dir.path(), after);
    let first = ask(None);
    assert!(first.whole && first.documents.len() == 2);
    let quiet = ask(Some(first.generation));
    assert!(!quiet.whole && quiet.documents.is_empty() && quiet.gone.is_empty());
    std::fs::write(dir.path().join("b.md"), "# B, longer now").unwrap();
    std::fs::remove_file(dir.path().join("a.md")).unwrap();
    // Unseen until the disk hub tells: the index keeps what it read.
    assert!(ask(Some(quiet.generation)).documents.is_empty());
    index.changed(&dir.path().join("b.md"), false);
    index.changed(&dir.path().join("a.md"), true);
    let again = ask(Some(quiet.generation));
    assert_eq!(again.documents.len(), 1);
    assert!(again.documents[0].path.ends_with("b.md"));
    assert!(again.gone.len() == 1 && again.gone[0].ends_with("a.md"));
    // A caller that has seen nothing gets the whole index.
    assert!(ask(None).whole);
    // Other folders push this one out; indexed again, a caller still
    // holding its old generation gets the whole index, not "no change".
    let held = first.generation;
    for _ in 0..ROOTS_KEPT {
        refresh(&index, tempfile::tempdir().unwrap().path(), None);
    }
    std::fs::write(dir.path().join("c.md"), "# C").unwrap();
    let back = ask(Some(held));
    assert!(back.whole && back.documents.len() == 2);
}

#[test]
fn an_ask_reads_the_disk_only_where_the_hub_said_something_changed() {
    use crate::walk::io::{counted, one_at_a_time, Counts};
    let _alone = one_at_a_time();
    let dir = tempfile::tempdir().unwrap();
    for i in 0..20 {
        std::fs::write(dir.path().join(format!("n{i}.md")), format!("# N{i}")).unwrap();
    }
    let index = MetadataIndex::default();
    let first = refresh(&index, dir.path(), None);
    assert_eq!(first.documents.len(), 20);
    // Asked again with nothing said: no call to the disk at all, which on
    // a network drive was a round trip for every note at every ask.
    let quiet = counted(dir.path(), || {
        refresh(&index, dir.path(), Some(first.generation));
    });
    assert_eq!(quiet, Counts::default());
    // One note written: that note alone looked at and read.
    let edited = dir.path().join("n3.md");
    std::fs::write(&edited, "# N3, edited").unwrap();
    index.changed(&edited, false);
    let mut seen = None;
    let one = counted(dir.path(), || {
        seen = Some(refresh(&index, dir.path(), Some(first.generation)))
    });
    assert_eq!((one.stats, one.opens), (1, 1));
    assert_eq!(seen.unwrap().documents[0].title, "N3, edited");
    // Back from another app, the folder not one the system reports:
    // every note looked at again, only the changed ones read.
    index.forget_outside(&[]);
    let all = counted(dir.path(), || {
        refresh(&index, dir.path(), Some(first.generation));
    });
    assert_eq!((all.stats, all.opens), (20, 0));
}

#[test]
fn a_walk_cut_short_reports_no_file_it_missed_as_gone() {
    let dir = tempfile::tempdir().unwrap();
    for name in ["a.md", "b.md", "c.md"] {
        std::fs::write(dir.path().join(name), "# Note").unwrap();
    }
    let index = MetadataIndex::default();
    let first = refresh(&index, dir.path(), None);
    assert_eq!(first.documents.len(), 3);
    // The next walk stops after one file: the other two are still there.
    let short = crate::walk::Limits {
        files: 1,
        ..crate::walk::LIMITS
    };
    std::fs::remove_file(dir.path().join("c.md")).unwrap();
    index.changed(&dir.path().join("c.md"), true);
    let cut = refresh_within(&index, dir.path(), Some(first.generation), &short);
    assert!(cut.gone.iter().all(|path| path.ends_with("c.md")));
    // A whole walk says what really went.
    let whole = refresh(&index, dir.path(), Some(first.generation));
    assert!(whole.gone.len() == 1 && whole.gone[0].ends_with("c.md"));
    assert_eq!(refresh(&index, dir.path(), None).documents.len(), 2);
}

#[test]
fn front_matter_is_read_as_the_app_does() {
    for (name, text, yaml, _) in crate::ai::workspace::tests::frontmatter_cases() {
        assert_eq!(front_matter(&text).0, yaml, "{name}");
    }
}

/// What the index costs on a slow drive, each disk call `ms` long:
/// `TEXTUS_TIMINGS=1 cargo test --lib slow_drive_timings -- --ignored --nocapture`.
#[test]
#[ignore]
#[cfg(debug_assertions)]
fn slow_drive_timings() {
    for (files, ms) in [(49, 30), (49, 150), (500, 30), (500, 150)] {
        let dir = tempfile::tempdir().unwrap();
        for i in 0..files {
            let sub = dir.path().join(format!("db{}", i % 5));
            std::fs::create_dir_all(&sub).unwrap();
            std::fs::write(
                sub.join(format!("n{i}.md")),
                format!("---\nrate: {i}\n---\n# N{i}\n"),
            )
            .unwrap();
        }
        let index = MetadataIndex::default();
        crate::walk::io::set_latency_ms(ms);
        let time = |f: &dyn Fn()| {
            let at = std::time::Instant::now();
            f();
            at.elapsed().as_millis()
        };
        let cold = time(&|| assert_eq!(refresh(&index, dir.path(), None).documents.len(), files));
        let walks = time(&|| {
            index.forget_outside(&[]);
            refresh(&index, dir.path(), Some(0));
        });
        let warm = time(&|| {
            refresh(&index, dir.path(), Some(0));
        });
        let edited = dir.path().join("db0").join("n0.md");
        std::fs::write(&edited, "---\nrate: 99\n---\n# N0, edited\n").unwrap();
        told_written(&index, &edited);
        let edit = time(&|| {
            refresh(&index, dir.path(), Some(0));
        });
        crate::walk::io::set_latency_ms(0);
        println!("TIMING files={files} latency={ms}ms cold={cold}ms again={warm}ms after-edit={edit}ms window-back={walks}ms");
    }
}

/// What the disk hub tells the index of a file written.
fn told_written(index: &MetadataIndex, path: &Path) {
    index.changed(path, false);
}
