use super::*;

fn place(at: &str) -> Place {
    Place {
        at: PathBuf::from(at),
        remote: false,
    }
}

#[test]
fn what_every_window_follows_is_followed_once_by_each_spelling() {
    let mut state = State::default();
    state
        .places
        .insert("/link/notes".into(), place("/real/notes"));
    state
        .places
        .insert("/real/notes".into(), place("/real/notes"));
    state
        .places
        .insert("/real/notes/a.md".into(), place("/real/notes/a.md"));
    state.wants.insert(
        "main".into(),
        Want {
            dirs: ["/link/notes".to_string()].into(),
            files: ["/real/notes/a.md".to_string()].into(),
            trees: BTreeSet::new(),
            ..Want::default()
        },
    );
    state.wants.insert(
        "window-2".into(),
        Want {
            dirs: ["/real/notes".to_string()].into(),
            files: BTreeSet::new(),
            trees: BTreeSet::new(),
            ..Want::default()
        },
    );
    state.refollow();
    assert_eq!(state.followed.len(), 2);
    let folder = &state.followed[&(PathBuf::from("/real/notes"), Kind::Dir)];
    assert_eq!(folder.given.len(), 2);

    // The first look is where changes are told from; a change after it
    // names the folder as each window gave it.
    let first = state.differences(&[(
        PathBuf::from("/real/notes"),
        Kind::Dir,
        DiskState::Unavailable { error: "x".into() },
    )]);
    assert!(first.dirs.is_empty());
    let changed = state.differences(&[(PathBuf::from("/real/notes"), Kind::Dir, DiskState::Gone)]);
    assert_eq!(changed.dirs, vec!["/link/notes", "/real/notes"]);

    // A window closes: only what the other follows stays, and places
    // nobody gives any more are let go.
    state.wants.remove("main");
    state.refollow();
    assert_eq!(state.followed.len(), 1);
    assert!(!state.places.contains_key("/link/notes"));
}

#[test]
fn the_apps_own_writes_are_kept_only_for_followed_folders() {
    let mut state = State::default();
    state
        .places
        .insert("/real/notes".into(), place("/real/notes"));
    state.wants.insert(
        "main".into(),
        Want {
            dirs: ["/real/notes".to_string()].into(),
            files: BTreeSet::new(),
            trees: BTreeSet::new(),
            ..Want::default()
        },
    );
    state.refollow();
    let present = DiskState::Gone;
    state.note_own(Path::new("/real/notes/a.md"), &present, None);
    state.note_own(Path::new("/elsewhere/b.md"), &present, None);
    assert!(state.echoes_own(Path::new("/real/notes/a.md"), &present));
    assert!(!state.echoes_own(Path::new("/elsewhere/b.md"), &present));
    // Its folder no longer followed: let go.
    state.wants.clear();
    state.refollow();
    assert!(!state.echoes_own(Path::new("/real/notes/a.md"), &present));
}

/// What the walk never enters (`.git`, `node_modules`, a hidden file)
/// leaves every index of the open folder as it was; an ignore file does not.
#[test]
fn only_what_a_walk_lists_tells_the_open_folders_indexes() {
    let mut state = State::default();
    state.followed.insert(
        (PathBuf::from("/real/notes"), Kind::Tree),
        Followed {
            given: ["/notes".to_string()].into(),
            seen: None,
            polled: false,
            remote: false,
            in_sight: false,
        },
    );
    let holding = |rel: &str| state.trees_holding(&Path::new("/real/notes").join(rel));
    for unlisted in [".git/index.lock", ".obsidian/workspace.json", ".DS_Store"] {
        assert!(holding(unlisted).is_empty(), "{unlisted}");
    }
    assert!(holding("node_modules/x/a.md").is_empty());
    for listed in ["a.md", "drafts/b.md", ".gitignore", "drafts"] {
        assert_eq!(holding(listed), vec!["/notes".to_string()], "{listed}");
    }
    assert!(state.trees_holding(Path::new("/elsewhere/a.md")).is_empty());
}

fn wanting(state: &mut State, label: &str, want: Want) -> Vec<(PathBuf, Kind)> {
    for given in want.dirs.iter().chain(want.files.iter()) {
        state.places.insert(given.clone(), place(given));
    }
    state.want(label, want)
}

/// The poll looks only at what is on screen: a tab in front of a visible
/// window, a folder its tree shows. A tab coming forward, or the window
/// coming back on screen, is looked at then.
#[test]
fn only_what_is_in_sight_is_polled_and_it_is_looked_at_as_it_comes() {
    let mut state = State::default();
    let files = ["/share/a.md".to_string(), "/share/b.md".to_string()];
    let want = |shown: &str, visible: bool| Want {
        dirs: ["/share".to_string()].into(),
        files: files.clone().into(),
        shown: [shown.to_string()].into(),
        visible,
        ..Want::default()
    };
    // First followed: everything is looked at once, as where it stands.
    assert_eq!(
        wanting(&mut state, "main", want("/share/a.md", true)).len(),
        3
    );
    for followed in state.followed.values_mut() {
        followed.seen = Some(DiskState::Gone);
    }
    let polled = |state: &State| {
        let mut all: Vec<PathBuf> = state.watched_in_sight().map(|(p, _)| p).collect();
        all.sort();
        all
    };
    assert_eq!(
        polled(&state),
        [PathBuf::from("/share"), PathBuf::from("/share/a.md")]
    );
    // Tab b comes forward: looked at now, polled from now on.
    let came = wanting(&mut state, "main", want("/share/b.md", true));
    assert_eq!(came, [(PathBuf::from("/share/b.md"), Kind::File)]);
    // The window goes off screen: nothing is polled.
    assert!(wanting(&mut state, "main", want("/share/b.md", false)).is_empty());
    assert!(polled(&state).is_empty());
    // Back on screen: what it shows is looked at at once.
    assert_eq!(
        wanting(&mut state, "main", want("/share/b.md", true)).len(),
        2
    );
}

/// A tab's file is told of at its first look: it may have changed between
/// the tab's read and the follow, and the tab tells by its version.
#[test]
fn a_files_first_look_is_told_a_folders_is_not() {
    let mut state = State::default();
    wanting(
        &mut state,
        "main",
        Want {
            dirs: ["/notes".to_string()].into(),
            files: ["/notes/a.md".to_string()].into(),
            ..Want::default()
        },
    );
    let first = state.differences(&[
        (PathBuf::from("/notes"), Kind::Dir, DiskState::Gone),
        (PathBuf::from("/notes/a.md"), Kind::File, DiskState::Gone),
    ]);
    assert!(first.dirs.is_empty());
    assert_eq!(first.files.len(), 1);
}

/// The app's own change is told by the paths the windows follow, however
/// the writer spelled it: under a followed folder, by that folder's name.
#[test]
fn the_apps_own_change_is_told_as_the_windows_spell_it() {
    use super::announce::Told;
    let mut state = State::default();
    state
        .places
        .insert("/link/notes".into(), place("/real/notes"));
    state.wants.insert(
        "main".into(),
        Want {
            dirs: ["/link/notes".to_string()].into(),
            ..Want::default()
        },
    );
    state.refollow();
    let told = |path: &str| Told {
        given: PathBuf::from(path.replace("/real", "/elsewhere")),
        at: Some(PathBuf::from(path)),
        now: DiskState::Gone,
        dir: None,
    };
    let under = |rel: &str| {
        Path::new("/link/notes")
            .join(rel)
            .to_string_lossy()
            .into_owned()
    };
    let changed = state.told(&[told("/real/notes/a.md")], true);
    assert_eq!(changed.dirs, vec!["/link/notes".to_string()]);
    assert_eq!(changed.files[0].path, under("a.md"));
    let deeper = state.told(&[told("/real/notes/sub/b.md")], true);
    assert_eq!(deeper.dirs, vec![under("sub")]);
    // Nothing followed holds it: as the writer spelled it.
    let away = state.told(&[told("/real/away/c.md")], true);
    assert_eq!(away.files[0].path, "/elsewhere/away/c.md");
}
