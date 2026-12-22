use super::*;
use crate::text_encoding::TextEncoding;

fn version_of(path: &Path) -> Version {
    DiskState::of(path).version().cloned().expect("a file")
}

fn saved_at(written: Written) -> (String, Version) {
    match written {
        Written::Saved { path, version, .. } => (path, version),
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
    let (at, version) =
        saved_at(write_now(&file, "two", TextEncoding::Utf8, Some(&read.version)).unwrap());
    assert_eq!(Path::new(&at), file);
    assert_eq!(version, version_of(&file));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "two");
    // Written again from the version this write gave: no conflict with itself.
    saved_at(write_now(&file, "three", TextEncoding::Utf8, Some(&version)).unwrap());
}

#[test]
fn another_apps_edit_since_the_read_is_not_written_over() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.md");
    std::fs::write(&file, "mine").unwrap();
    let read = read_now(&file).unwrap();
    crate::atomic::write_sync(&file, "theirs").unwrap();
    let written = write_now(
        &file,
        "mine, edited",
        TextEncoding::Utf8,
        Some(&read.version),
    )
    .unwrap();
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
    let written = write_with(
        &file,
        "mine, edited",
        TextEncoding::Utf8,
        Some(&read.version),
        || {
            std::fs::write(&file, "theirs, longer").unwrap();
        },
    )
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
        write_now(&file, "edited", TextEncoding::Utf8, Some(&read.version)).unwrap(),
        Written::Gone
    );
    assert!(!file.exists());
    // Recreate, the user said: written expecting nothing.
    saved_at(write_now(&file, "edited", TextEncoding::Utf8, None).unwrap());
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
    let (at, _) =
        saved_at(write_now(&old, "edited", TextEncoding::Utf8, Some(&read.version)).unwrap());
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
        write_now(&old, "edited", TextEncoding::Utf8, Some(&read.version)).unwrap(),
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
    let written = write_with(
        &file,
        "edited",
        TextEncoding::Utf8,
        Some(&read.version),
        || {
            std::fs::rename(&mount, &away).unwrap();
        },
    );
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
    saved_at(write_now(&file, "text", TextEncoding::Utf8, None).unwrap());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "text");
}

#[tokio::test]
async fn a_gbk_document_reads_and_saves_back_as_gb18030() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("笔记.md");
    let (gbk, _, _) = encoding_rs::GBK.encode("# 第一章\n\n中文笔记。\n");
    std::fs::write(&file, &gbk).unwrap();
    let read = read(file.to_string_lossy().into_owned()).await.unwrap();
    assert_eq!(read.text, "# 第一章\n\n中文笔记。\n");
    assert_eq!(read.encoding, TextEncoding::Gb18030);
    // A character GBK lacks still fits: the file is written as GB18030.
    let text = format!("{}€ 😀\n", read.text);
    let written = write(
        file.to_string_lossy().into_owned(),
        text.clone(),
        Some(read.version),
        Some(read.encoding),
    )
    .await
    .unwrap();
    saved_at(written);
    let bytes = std::fs::read(&file).unwrap();
    assert!(std::str::from_utf8(&bytes).is_err(), "still not UTF-8");
    assert_eq!(read_now(&file).unwrap().text, text);
}

#[tokio::test]
async fn converted_to_utf8_a_document_is_written_as_utf8() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.txt");
    std::fs::write(&file, [0xFF, 0xFE, b'h', 0, b'i', 0]).unwrap();
    let read = read_now(&file).unwrap();
    assert_eq!(
        (read.text.as_str(), read.encoding),
        ("\u{FEFF}hi", TextEncoding::Utf16le)
    );
    let path = file.to_string_lossy().into_owned();
    saved_at(
        write(path, "hi".into(), Some(read.version), None)
            .await
            .unwrap(),
    );
    assert_eq!(std::fs::read(&file).unwrap(), b"hi");
}

#[test]
fn a_binary_file_is_still_refused() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.md");
    std::fs::write(&file, b"\x89PNG\r\n\x1a\n\0\0\xff").unwrap();
    assert_eq!(
        read_now(&file).unwrap_err().kind(),
        std::io::ErrorKind::InvalidData
    );
}

#[tokio::test]
async fn a_windows_gbk_document_keeps_its_euro_byte_and_refuses_what_gbk_lacks() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("price.md");
    let path = file.to_string_lossy().into_owned();
    std::fs::write(&file, b"price \x80 5\n").unwrap();
    let read = read(path.clone()).await.unwrap();
    assert_eq!(
        (read.text.as_str(), read.encoding),
        ("price € 5\n", TextEncoding::Gbk)
    );
    // Edited and saved: the euro sign is still the one byte.
    let written = write(
        path.clone(),
        "price € 6\n".into(),
        Some(read.version),
        Some(read.encoding),
    )
    .await
    .unwrap();
    let (_, version) = saved_at(written);
    assert_eq!(std::fs::read(&file).unwrap(), b"price \x80 6\n");
    // An emoji GBK has no byte for: not written, the file as it was.
    let refused = write(
        path.clone(),
        "price € 6 😀\n".into(),
        Some(version.clone()),
        Some(TextEncoding::Gbk),
    )
    .await
    .unwrap_err();
    assert!(crate::errors::is(&refused, "notInEncoding"), "{refused}");
    assert_eq!(std::fs::read(&file).unwrap(), b"price \x80 6\n");
    // Converted to UTF-8, it saves.
    let written = write(path, "price € 6 😀\n".into(), Some(version), None);
    saved_at(written.await.unwrap());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "price € 6 😀\n");
}
