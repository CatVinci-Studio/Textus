use super::*;

#[test]
fn temp_files_are_unique_private_and_removed_on_drop() {
    let a = TempFile::create("textus-test-", ".html", "<p>a</p>").unwrap();
    let b = TempFile::create("textus-test-", ".html", "<p>b</p>").unwrap();
    assert_ne!(a.path(), b.path());
    assert_eq!(std::fs::read_to_string(a.path()).unwrap(), "<p>a</p>");
    let name = a.path().file_name().unwrap().to_str().unwrap();
    assert!(name.starts_with("textus-test-") && name.ends_with(".html"));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(a.path()).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
    }
    let path = a.path().to_path_buf();
    drop(a);
    assert!(!path.exists());
}

#[test]
fn temp_dirs_are_unique_private_and_removed_on_drop() {
    let mut a = TempDir::create("textus-test-").unwrap();
    let b = TempDir::create("textus-test-").unwrap();
    assert_ne!(a.path, b.path);
    let file = a.write_file("shot.png", "png").unwrap();
    assert_eq!(file, a.path.join("shot.png"));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "png");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = |path: &Path| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&a.path), 0o700);
        assert_eq!(mode(&file), 0o600);
    }
    let dir = a.path.clone();
    drop(a);
    assert!(!file.exists() && !dir.exists());
}

#[test]
fn a_temp_dir_never_reuses_what_is_already_there() {
    let mut temp = TempDir::create("textus-test-").unwrap();
    assert_eq!(
        create_private_dir(&temp.path).unwrap_err().kind(),
        std::io::ErrorKind::AlreadyExists
    );
    temp.write_file("shot.png", "one").unwrap();
    let again = temp.write_file("shot.png", "two").unwrap_err();
    assert_eq!(again.kind(), std::io::ErrorKind::AlreadyExists);
    assert_eq!(
        temp.write_file("../shot.png", "x").unwrap_err().kind(),
        std::io::ErrorKind::InvalidInput
    );
}

// Unix only: symlinks.
#[cfg(unix)]
#[test]
fn a_planted_symlink_is_not_followed() {
    let temp = TempDir::create("textus-test-").unwrap();
    let target = temp.path.join("target");
    let planted = temp.path.join("planted");
    std::os::unix::fs::symlink(&target, &planted).unwrap();
    assert!(create_private_dir(&planted).is_err());
    assert!(create_private_file(&planted).is_err());
    assert!(!target.exists());
    std::fs::remove_file(&planted).unwrap();
}

fn scratch_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("textus-atomic-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn leftovers(dir: &Path) -> Vec<String> {
    std::fs::read_dir(dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.ends_with(".tmp"))
        .collect()
}

#[test]
fn replaces_the_target_and_leaves_no_temp_file() {
    let dir = scratch_dir("sync");
    let path = dir.join("doc.md");
    write_sync(&path, "one").unwrap();
    write_sync(&path, "two").unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "two");
    assert!(leftovers(&dir).is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}

/// A name near the system's 255-byte limit still saves: its temp file's
/// name is kept within the limit too, cut on a character, not mid-letter.
#[test]
fn a_name_near_the_length_limit_still_saves() {
    let dir = scratch_dir("long");
    // Counted in bytes (ext4, NTFS's UTF-16 units) or in characters (APFS):
    // the longest either way.
    for name in [
        format!("{}.md", "n".repeat(250)),
        format!("{}.md", "\u{6587}".repeat(83)),
    ] {
        let path = dir.join(&name);
        write_sync(&path, "long").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "long");
        assert!(leftovers(&dir).is_empty());
        assert!(is_temp_name(&tmp_path(&path)));
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_failed_write_cleans_up_its_temp_file() {
    let dir = scratch_dir("fail");
    // Renaming a file over a non-empty directory fails on every OS.
    let target = dir.join("taken");
    std::fs::create_dir_all(target.join("inside")).unwrap();
    assert!(write_sync(&target, "x").is_err());
    assert!(leftovers(&dir).is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
async fn the_async_writer_writes_too() {
    let dir = scratch_dir("async");
    let path = dir.join("draft.json");
    write(&path, b"{}").await.unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "{}");
    assert!(leftovers(&dir).is_empty());
    let _ = std::fs::remove_dir_all(&dir);
}

// Unix only: modes and symlinks.
#[cfg(unix)]
#[test]
fn a_replaced_file_keeps_its_mode_and_a_read_only_one_is_refused() {
    use std::os::unix::fs::PermissionsExt;
    let dir = scratch_dir("mode");
    let shared = dir.join("shared.md");
    std::fs::write(&shared, "one").unwrap();
    std::fs::set_permissions(&shared, std::fs::Permissions::from_mode(0o664)).unwrap();
    write_sync(&shared, "two").unwrap();
    assert_eq!(std::fs::read_to_string(&shared).unwrap(), "two");
    let mode = std::fs::metadata(&shared).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode, 0o664, "the mode it had, not the default");

    let locked = dir.join("locked.md");
    std::fs::write(&locked, "keep").unwrap();
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o444)).unwrap();
    let err = write_sync(&locked, "lost").unwrap_err();
    assert_eq!(err.kind(), std::io::ErrorKind::PermissionDenied);
    assert_eq!(std::fs::read_to_string(&locked).unwrap(), "keep");
    assert!(leftovers(&dir).is_empty());
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o644)).unwrap();
    let _ = std::fs::remove_dir_all(&dir);
}

#[cfg(unix)]
#[test]
fn a_symlink_is_written_through_not_replaced() {
    let dir = scratch_dir("link");
    let real = dir.join("real.md");
    let link = dir.join("link.md");
    std::fs::write(&real, "one").unwrap();
    std::os::unix::fs::symlink(&real, &link).unwrap();
    write_sync(&link, "two").unwrap();
    assert!(std::fs::symlink_metadata(&link)
        .unwrap()
        .file_type()
        .is_symlink());
    assert_eq!(std::fs::read_to_string(&real).unwrap(), "two");
    let _ = std::fs::remove_dir_all(&dir);
}

// Unix only: what it checks is the file mode, which Windows doesn't have.
#[cfg(unix)]
#[test]
fn secrets_are_owner_only_and_replace_atomically() {
    use std::os::unix::fs::PermissionsExt;
    let path = std::env::temp_dir().join(format!("textus-secret-{}.json", std::process::id()));
    write_secret_sync(&path, "one").unwrap();
    write_secret_sync(&path, "two").unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "two");
    let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode, 0o600);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn a_move_renames_and_never_goes_over_what_is_there() {
    let dir = scratch_dir("move-entry");
    let from = dir.join("notes");
    std::fs::create_dir_all(from.join("inner")).unwrap();
    std::fs::write(from.join("inner/a.md"), "a").unwrap();
    let taken = dir.join("taken");
    std::fs::create_dir(&taken).unwrap();
    std::fs::write(taken.join("keep.md"), "keep").unwrap();
    // A folder there already: nothing moves, nothing of it goes.
    assert!(move_entry(&from, &taken).is_err());
    assert_eq!(
        std::fs::read_to_string(taken.join("keep.md")).unwrap(),
        "keep"
    );
    assert!(from.join("inner/a.md").exists());
    let to = dir.join("moved");
    move_entry(&from, &to).unwrap();
    assert_eq!(std::fs::read_to_string(to.join("inner/a.md")).unwrap(), "a");
    assert!(!from.exists());
    let _ = std::fs::remove_dir_all(&dir);
}

/// A file there, or a link to nothing (which `exists` doesn't see), is never
/// moved over, even when it appeared after the caller looked.
#[cfg(unix)]
#[test]
fn a_move_never_replaces_a_file_or_a_dangling_link() {
    let dir = scratch_dir("move-over");
    let from = dir.join("a.md");
    std::fs::write(&from, "a").unwrap();
    let file = dir.join("b.md");
    std::fs::write(&file, "b").unwrap();
    let err = move_entry(&from, &file).unwrap_err();
    assert_eq!(err.kind(), std::io::ErrorKind::AlreadyExists, "{err}");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "b");
    let link = dir.join("link.md");
    std::os::unix::fs::symlink("nowhere.md", &link).unwrap();
    let err = move_entry(&from, &link).unwrap_err();
    assert_eq!(err.kind(), std::io::ErrorKind::AlreadyExists, "{err}");
    assert!(std::fs::symlink_metadata(&link).unwrap().is_symlink());
    assert_eq!(std::fs::read_to_string(&from).unwrap(), "a");
    let _ = std::fs::remove_dir_all(&dir);
}

/// A new case, or Unicode form, of its own name is a rename over itself
/// where the disk finds names either way; elsewhere it is a new name.
#[test]
fn a_move_to_another_spelling_of_its_own_name_goes_through() {
    let dir = scratch_dir("move-respell");
    let from = dir.join("notes.md");
    std::fs::write(&from, "n").unwrap();
    let to = dir.join("Notes.md");
    move_entry(&from, &to).unwrap();
    let names: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    assert_eq!(names, vec![std::ffi::OsString::from("Notes.md")]);
    let _ = std::fs::remove_dir_all(&dir);
}

/// A move to another disk whose original can't go to the Trash (tests have
/// none, like a share) says so as `noTrash`, not the system's "Cross-device
/// link"; the copy is taken back. Runs where the temp folder and the build
/// folder are on two disks.
#[cfg(unix)]
#[test]
fn a_move_across_disks_with_no_trash_says_so() {
    use std::os::unix::fs::MetadataExt;
    let here = scratch_dir("cross-from");
    let there = Path::new(env!("CARGO_MANIFEST_DIR")).join("target");
    let dev = |p: &Path| std::fs::metadata(p).ok().map(|m| m.dev());
    if dev(&there).is_some_and(|there| Some(there) != dev(&here)) {
        let from = here.join("a.md");
        std::fs::write(&from, "a").unwrap();
        let to = there.join(format!("textus-cross-{}.md", std::process::id()));
        let why = move_entry(&from, &to).unwrap_err().to_string();
        assert!(crate::errors::is(&why, "noTrash"), "{why}");
        assert!(from.exists() && !to.exists());
    }
    let _ = std::fs::remove_dir_all(&here);
}

#[cfg(unix)]
#[test]
fn a_copy_across_disks_keeps_links_as_links() {
    let dir = scratch_dir("copy-entry");
    let from = dir.join("from");
    std::fs::create_dir(&from).unwrap();
    std::fs::write(from.join("a.md"), "a").unwrap();
    std::os::unix::fs::symlink("a.md", from.join("link.md")).unwrap();
    let to = dir.join("to");
    copy_entry(&from, &to).unwrap();
    assert_eq!(std::fs::read_to_string(to.join("a.md")).unwrap(), "a");
    let link = std::fs::symlink_metadata(to.join("link.md")).unwrap();
    assert!(link.file_type().is_symlink());
    // A copy over something already there is refused, and that is kept.
    assert!(copy_whole(&dir.join("gone"), &to).is_err());
    assert_eq!(std::fs::read_to_string(to.join("a.md")).unwrap(), "a");
    let _ = std::fs::remove_dir_all(&dir);
}

/// Windows reads a file's identity too: two files are never one, so a
/// case-only rename in a folder that tells case apart can't replace another.
#[cfg(windows)]
#[test]
fn two_files_are_never_the_same_file() {
    let dir = scratch_dir("same-file");
    let (a, b) = (dir.join("a.md"), dir.join("b.md"));
    std::fs::write(&a, "a").unwrap();
    std::fs::write(&b, "b").unwrap();
    assert!(!same_file(&a, &b));
    assert!(same_file(&a, &dir.join("A.md")));
    assert!(same_file(&dir, &dir));
    let _ = std::fs::remove_dir_all(&dir);
}

/// A save keeps what Finder holds on the file - its tags, an xattr - and
/// its creation date, while its modification time moves on.
#[cfg(target_os = "macos")]
#[test]
fn a_save_keeps_tags_and_creation_date() {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let dir = scratch_dir("keep-meta");
    let path = dir.join("tagged.md");
    std::fs::write(&path, "one").unwrap();
    let c = CString::new(path.as_os_str().as_bytes()).unwrap();
    let name = CString::new("com.apple.metadata:_kMDItemUserTags").unwrap();
    let tags = b"bplist00\xa1\x01UBlue\n4\x08\x0a\x00\x00\x00\x00\x00\x00\x01\x01\x00\x00\x00\x00\x00\x00\x00\x02\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x12";
    let set = unsafe {
        libc::setxattr(
            c.as_ptr(),
            name.as_ptr(),
            tags.as_ptr().cast(),
            tags.len(),
            0,
            0,
        )
    };
    assert_eq!(set, 0);
    let before = std::fs::metadata(&path).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(20));
    write_sync(&path, "two").unwrap();
    let after = std::fs::metadata(&path).unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "two");
    let mut buf = [0u8; 256];
    let got = unsafe {
        libc::getxattr(
            c.as_ptr(),
            name.as_ptr(),
            buf.as_mut_ptr().cast(),
            buf.len(),
            0,
            0,
        )
    };
    assert_eq!(got, tags.len() as isize, "the tags are gone");
    assert_eq!(&buf[..tags.len()], tags);
    assert_eq!(after.created().unwrap(), before.created().unwrap());
    assert!(after.modified().unwrap() > before.modified().unwrap());
    let _ = std::fs::remove_dir_all(&dir);
}
