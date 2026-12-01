use super::*;

fn place(at: &str) -> Option<Place> {
    Some(Place {
        at: PathBuf::from(at),
        remote: false,
    })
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
        },
    );
    state.wants.insert(
        "window-2".into(),
        Want {
            dirs: ["/real/notes".to_string()].into(),
            files: BTreeSet::new(),
            trees: BTreeSet::new(),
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
        },
    );
    state.refollow();
    let present = DiskState::Gone;
    state.note_own(Path::new("/real/notes/a.md"), &present);
    state.note_own(Path::new("/elsewhere/b.md"), &present);
    assert!(state.is_own(Path::new("/real/notes/a.md"), &present));
    assert!(!state.is_own(Path::new("/elsewhere/b.md"), &present));
    // Its folder no longer followed: let go.
    state.wants.clear();
    state.refollow();
    assert!(!state.is_own(Path::new("/real/notes/a.md"), &present));
}
