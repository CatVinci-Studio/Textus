use super::*;

fn version_of(path: &Path) -> Version {
    DiskState::of(path).version().cloned().expect("a file")
}

fn saved_at(written: Written) -> (String, Version) {
    match written {
        Written::Saved { path, version } => (path, version),
        other => panic!("not saved: {other:?}"),
    }
}

#[test]
fn a_write_over_the_version_read_saves_and_gives_the_new_version() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.md");
    std::fs::write(&file, "one").unwrap();
    let read = read_now(&file).unwrap();
    assert_eq!(read.text, "one");
    let (at, version) = saved_at(write_now(&file, b"two", Some(&read.version), None).unwrap());
    assert_eq!(Path::new(&at), file);
    assert_eq!(version, version_of(&file));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "two");
    // Written again from the version this write gave: no conflict with itself.
    saved_at(write_now(&file, b"three", Some(&version), None).unwrap());
}

#[test]
fn another_apps_edit_since_the_read_is_not_written_over() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.md");
    std::fs::write(&file, "mine").unwrap();
    let read = read_now(&file).unwrap();
    crate::atomic::write_sync(&file, "theirs").unwrap();
    let written = write_now(&file, b"mine, edited", Some(&read.version), None).unwrap();
    assert_eq!(
        written,
        Written::Changed {
            version: version_of(&file)
        }
    );
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "theirs");
}

#[test]
fn another_apps_edit_during_the_write_is_not_written_over() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.md");
    std::fs::write(&file, "mine").unwrap();
    let read = read_now(&file).unwrap();
    let written = write_with(&file, b"mine, edited", Some(&read.version), None, || {
        std::fs::write(&file, "theirs, longer").unwrap();
    })
    .unwrap();
    assert!(matches!(written, Written::Changed { .. }), "{written:?}");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "theirs, longer");
    // The new text written beside it went away.
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}

#[test]
fn a_file_deleted_since_the_read_is_not_made_again() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.md");
    std::fs::write(&file, "mine").unwrap();
    let read = read_now(&file).unwrap();
    std::fs::remove_file(&file).unwrap();
    assert_eq!(
        write_now(&file, b"edited", Some(&read.version), None).unwrap(),
        Written::Gone
    );
    assert!(!file.exists());
    // Recreate, the user said: written expecting nothing.
    saved_at(write_now(&file, b"edited", None, None).unwrap());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "edited");
}

#[test]
fn a_file_the_app_renamed_while_its_save_waited_is_saved_at_its_new_name() {
    let dir = tempfile::tempdir().unwrap();
    let old = dir.path().join("draft.md");
    std::fs::write(&old, "mine").unwrap();
    let read = read_now(&old).unwrap();
    // The tree renames it (and its folder) while the tab is dirty.
    let new = dir.path().join("final.md");
    crate::atomic::rename_or_respell(&old, &new).unwrap();
    let folder = dir.path().join("kept");
    std::fs::create_dir(&folder).unwrap();
    let moved = folder.join("final.md");
    crate::atomic::move_entry(&new, &moved).unwrap();
    let (at, _) = saved_at(write_now(&old, b"edited", Some(&read.version), None).unwrap());
    assert_eq!(Path::new(&at), moved);
    assert_eq!(std::fs::read_to_string(&moved).unwrap(), "edited");
    assert!(
        !old.exists() && !new.exists(),
        "the old names don't come back"
    );
}

#[test]
fn a_file_another_app_renamed_is_gone_not_followed() {
    let dir = tempfile::tempdir().unwrap();
    let old = dir.path().join("x.md");
    std::fs::write(&old, "mine").unwrap();
    let read = read_now(&old).unwrap();
    std::fs::rename(&old, dir.path().join("y.md")).unwrap();
    assert_eq!(
        write_now(&old, b"edited", Some(&read.version), None).unwrap(),
        Written::Gone
    );
}

#[test]
fn a_drive_gone_during_the_save_leaves_the_file_as_it_was_and_unsaved() {
    let share = tempfile::tempdir().unwrap();
    let mount = share.path().join("mount");
    std::fs::create_dir(&mount).unwrap();
    let file = mount.join("a.md");
    std::fs::write(&file, "mine").unwrap();
    let read = read_now(&file).unwrap();
    // The share drops while the new text is being written: its folder goes.
    let away = share.path().join("unmounted");
    let written = write_with(&file, b"edited", Some(&read.version), None, || {
        std::fs::rename(&mount, &away).unwrap();
    });
    assert!(
        !matches!(written, Ok(Written::Saved { .. })),
        "a save that didn't land is not called saved: {written:?}"
    );
    assert_eq!(std::fs::read_to_string(away.join("a.md")).unwrap(), "mine");
}

#[test]
fn a_new_file_gets_its_folders() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("new/deeper/a.md");
    saved_at(write_now(&file, b"text", None, None).unwrap());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "text");
}
