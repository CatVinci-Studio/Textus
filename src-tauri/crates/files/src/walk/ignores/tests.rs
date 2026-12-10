use super::super::{ignored_in, Found, SKIPPED_DIRS};
use ignore::WalkBuilder;
use std::fs;
use std::path::{Path, PathBuf};

fn touch(root: &Path, rel: &str) {
    let path = root.join(rel);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, b"x").unwrap();
}

/// What the walk itself leaves out of `dir`'s entries: what `ignored_in`
/// must agree with.
fn walk_ignored_in(dir: &Path) -> impl Fn(&Path, bool) -> bool {
    let kept: std::collections::HashSet<PathBuf> = WalkBuilder::new(dir)
        .require_git(false)
        .follow_links(false)
        .hidden(false)
        .max_depth(Some(1))
        .build()
        .flatten()
        .map(|entry| entry.into_path())
        .collect();
    move |path, is_dir| {
        let skipped = is_dir
            && path
                .file_name()
                .is_some_and(|n| SKIPPED_DIRS.contains(&n.to_string_lossy().as_ref()));
        skipped || !kept.contains(path)
    }
}

/// The entries of `dir` that `ignored_in` leaves out, checked against the
/// walk's own answer.
fn ignored_children(dir: &Path) -> std::collections::HashSet<PathBuf> {
    let entries: Vec<(PathBuf, bool, bool)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| {
            let kind = entry.file_type().ok();
            let is_dir = kind.is_some_and(|t| t.is_dir());
            let is_file = kind.is_some_and(|t| t.is_file());
            (entry.path(), is_dir, is_file)
        })
        .collect();
    let mut found = Found::default();
    for (path, _, is_file) in &entries {
        found.note(&path.file_name().unwrap().to_string_lossy(), *is_file);
    }
    let ours = ignored_in(dir, found);
    let walks = walk_ignored_in(dir);
    let mut ignored = std::collections::HashSet::new();
    for (path, is_dir, _) in entries {
        assert_eq!(
            ours(&path, is_dir),
            walks(&path, is_dir),
            "{} ignored as the walk says",
            path.display()
        );
        if ours(&path, is_dir) {
            ignored.insert(path);
        }
    }
    ignored
}

#[test]
fn names_the_ignored_and_skipped_entries_of_one_folder() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(".gitignore"), "*.log\nout/\n").unwrap();
    for rel in [
        "a.md",
        "b.log",
        "out/x.md",
        "node_modules/p.js",
        ".env",
        "sub/c.log",
    ] {
        touch(dir.path(), rel);
    }
    let mut names: Vec<String> = ignored_children(dir.path())
        .iter()
        .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    names.sort();
    assert_eq!(names, ["b.log", "node_modules", "out"]);
    // A parent folder's .gitignore counts too.
    let sub: Vec<PathBuf> = ignored_children(&dir.path().join("sub"))
        .into_iter()
        .collect();
    assert_eq!(sub, [dir.path().join("sub/c.log")]);
}

/// The names `ignored_children` gives for `rel` under `root`, sorted.
fn ignored_names(root: &Path, rel: &str) -> Vec<String> {
    let mut names: Vec<String> = ignored_children(&root.join(rel))
        .iter()
        .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

#[test]
fn agrees_with_the_walk_on_how_the_rules_of_each_file_and_folder_combine() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    for rel in [
        "a.log",
        "keep.log",
        "x.tmp",
        "p.draft",
        "out/o.md",
        "notes/out/o.md",
        "notes/a.log",
        "notes/keep.log",
        "notes/n.tmp",
        "notes/sub/q.secret",
        "notes/sub/q.md",
        "repo/r.log",
        "repo/r.local",
        "repo/inner/r.local",
        "repo/inner/i.log",
    ] {
        touch(root, rel);
    }
    // A pattern, a folder-only pattern, one anchored to the folder, and a
    // whitelist; .ignore wins over .gitignore in the same folder.
    fs::write(root.join(".gitignore"), "*.log\n!keep.log\n/out/\n*.tmp\n").unwrap();
    fs::write(root.join(".ignore"), "*.draft\n!x.tmp\n").unwrap();
    // A nearer folder's whitelist wins over a farther folder's pattern.
    fs::write(root.join("notes/.gitignore"), "!a.log\nkeep.log\n").unwrap();
    fs::write(root.join("notes/sub/.ignore"), "*.secret\n").unwrap();
    // A repository: its exclude counts, and the folders above still count
    // (the walk doesn't require Git).
    fs::create_dir_all(root.join("repo/.git/info")).unwrap();
    fs::write(root.join("repo/.git/info/exclude"), "*.local\n").unwrap();
    assert_eq!(ignored_names(root, ""), ["a.log", "out", "p.draft"]);
    assert_eq!(ignored_names(root, "notes"), ["keep.log", "n.tmp"]);
    assert_eq!(ignored_names(root, "notes/sub"), ["q.secret"]);
    assert_eq!(ignored_names(root, "repo"), ["r.local", "r.log"]);
    assert_eq!(ignored_names(root, "repo/inner"), ["i.log", "r.local"]);
}

#[test]
fn a_changed_ignore_file_in_the_folder_listed_counts_at_once() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    touch(root, "a.md");
    touch(root, "b.txt");
    fs::write(root.join(".gitignore"), "*.md\n").unwrap();
    assert_eq!(ignored_names(root, ""), ["a.md"]);
    // A different length, so a coarse clock can't hide the change.
    fs::write(root.join(".gitignore"), "*.txt\n# now text\n").unwrap();
    assert_eq!(ignored_names(root, ""), ["b.txt"]);
    fs::remove_file(root.join(".gitignore")).unwrap();
    assert!(ignored_names(root, "").is_empty());
}

#[test]
fn an_ignore_file_above_the_folder_listed_counts_once_the_hub_says_it_changed() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    touch(root, "sub/a.md");
    touch(root, "sub/b.txt");
    fs::write(root.join(".gitignore"), "*.md\n").unwrap();
    assert_eq!(ignored_names(root, "sub"), ["a.md"]);
    fs::write(root.join(".gitignore"), "*.txt\n# now text\n").unwrap();
    let _alone = crate::walk::io::one_at_a_time();
    // Nothing told: the rules above are the ones kept.
    let kept = ignored_in(&root.join("sub"), Found::default());
    assert!(kept(&root.join("sub/a.md"), false));
    super::forget_at(&root.join(".gitignore"));
    assert_eq!(ignored_names(root, "sub"), ["b.txt"]);
}

/// A vault opened through a link to it: matched by the path given, as the
/// walk matches by the real one, with the same answers.
#[cfg(unix)]
#[test]
fn a_folder_reached_through_a_link_is_matched_as_the_walk_matches_it() {
    let dir = tempfile::tempdir().unwrap();
    let real = dir.path().join("real vault");
    touch(&real, "notes/a.md");
    touch(&real, "notes/b.log");
    touch(&real, "out/x.md");
    fs::write(real.join(".gitignore"), "*.log\n/out/\n").unwrap();
    let link = dir.path().join("vault");
    std::os::unix::fs::symlink(&real, &link).unwrap();
    assert_eq!(ignored_names(&link, ""), ["out"]);
    assert_eq!(ignored_names(&link, "notes"), ["b.log"]);
}
