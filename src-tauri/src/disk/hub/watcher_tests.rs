use super::*;
use crate::disk::hub::{Followed, State};
use notify::event::{AccessKind, CreateKind, ModifyKind};
use std::sync::mpsc as std_mpsc;

fn event(kind: EventKind, paths: &[&Path]) -> notify::Result<Event> {
    let mut event = Event::new(kind);
    for path in paths {
        event = event.add_path(path.to_path_buf());
    }
    Ok(event)
}

/// A hub following `dir` (as the tree gave it, `given`) and its file `doc`.
fn following(dir: &Path, doc: &Path) -> State {
    let mut state = State::default();
    for (path, kind, given) in [
        (dir, Kind::Dir, "/given/notes"),
        (doc, Kind::File, "/given/notes/doc.md"),
    ] {
        state.followed.insert(
            (path.to_path_buf(), kind),
            Followed {
                given: [given.to_string()].into(),
                seen: Some(DiskState::of(path)),
                polled: false,
                remote: false,
            },
        );
    }
    state
}

fn now(paths: &[&Path]) -> Vec<(PathBuf, DiskState)> {
    paths
        .iter()
        .map(|p| (p.to_path_buf(), DiskState::of(p)))
        .collect()
}

/// What the hub sends for what the watcher touched.
fn sent(state: &mut State, paths: &[&Path]) -> crate::disk::hub::DiskChanged {
    let (looks, folders) = what_changed(state, &now(paths));
    let mut changed = state.differences(&looks);
    for dir in folders {
        changed
            .dirs
            .extend(state.followed[&(dir, Kind::Dir)].given.iter().cloned());
    }
    changed
}

#[test]
fn reads_and_the_saves_temp_file_touch_nothing() {
    let dir = Path::new("/real/notes");
    let read = event(EventKind::Access(AccessKind::Any), &[&dir.join("a.md")]);
    let temp = event(
        EventKind::Create(CreateKind::File),
        &[&dir.join(".a.md.1-0.tmp")],
    );
    assert_eq!(touched(&[read, temp]), Some(BTreeMap::new()));
    let lost: notify::Result<Event> = Err(notify::Error::generic("overflow"));
    assert_eq!(touched(&[lost]), None);
    let rescan = Ok(Event::new(EventKind::Other).set_flag(notify::event::Flag::Rescan));
    assert_eq!(touched(&[rescan]), None);
}

#[test]
fn another_apps_change_is_news_the_apps_own_write_is_not() {
    let root = tempfile::tempdir().unwrap();
    let dir = std::fs::canonicalize(root.path()).unwrap();
    let doc = dir.join("doc.md");
    std::fs::write(&doc, "one").unwrap();
    let mut state = following(&dir, &doc);

    // The app saves the document: announced (its new state noted), then
    // the watcher's echo of it says nothing, however late it comes.
    crate::atomic::write_sync(&doc, "two").unwrap();
    state.note_own(&doc, &DiskState::of(&doc));
    let echo = sent(&mut state, &[&doc]);
    assert!(echo.files.is_empty() && echo.dirs.is_empty(), "{echo:?}");

    // Another app writes it: the tab hears its new version, the tree the folder.
    std::fs::write(&doc, "theirs, longer").unwrap();
    let theirs = sent(&mut state, &[&doc]);
    assert_eq!(theirs.files.len(), 1);
    assert_eq!(theirs.files[0].path, "/given/notes/doc.md");
    assert_eq!(theirs.files[0].state, DiskState::of(&doc));
    assert_eq!(theirs.dirs, vec!["/given/notes".to_string()]);

    // A new file another app made: the folder, by the path the tree gave.
    let made = dir.join("new.md");
    std::fs::write(&made, "x").unwrap();
    assert_eq!(
        sent(&mut state, &[&made]).dirs,
        vec!["/given/notes".to_string()]
    );

    // The app's own new file: told by the announcement, not again by the echo.
    let own = dir.join("own.md");
    crate::atomic::write_sync(&own, "mine").unwrap();
    state.note_own(&own, &DiskState::of(&own));
    assert!(sent(&mut state, &[&own]).dirs.is_empty());
    // Removed by another app just after: news, however new the write.
    std::fs::remove_file(&own).unwrap();
    assert_eq!(
        sent(&mut state, &[&own]).dirs,
        vec!["/given/notes".to_string()]
    );
}

#[test]
fn a_followed_file_deleted_says_it_is_gone() {
    let root = tempfile::tempdir().unwrap();
    let dir = std::fs::canonicalize(root.path()).unwrap();
    let doc = dir.join("doc.md");
    std::fs::write(&doc, "one").unwrap();
    let mut state = following(&dir, &doc);
    std::fs::remove_file(&doc).unwrap();
    let changed = sent(&mut state, &[&doc]);
    assert_eq!(changed.files[0].state, DiskState::Gone);
    // Told once.
    assert!(sent(&mut state, &[&doc]).files.is_empty());
}

#[test]
fn windows_watches_the_topmost_folder_whole() {
    let dirs = [
        PathBuf::from("/a"),
        PathBuf::from("/a/b"),
        PathBuf::from("/c"),
    ];
    assert_eq!(watch_plan(dirs.iter(), false).len(), 3);
    let whole = watch_plan(dirs.iter(), true);
    assert_eq!(whole.len(), 2);
    assert_eq!(whole.get(Path::new("/a")), Some(&RecursiveMode::Recursive));
}

/// Runs `gather`; what it hands on comes back on the receiver.
fn gathering() -> (
    mpsc::UnboundedSender<notify::Result<Event>>,
    std_mpsc::Receiver<usize>,
) {
    let (tx, rx) = mpsc::unbounded_channel();
    let (out, handed) = std_mpsc::channel();
    tokio::spawn(gather(rx, move |batch| {
        let _ = out.send(batch.len());
    }));
    (tx, handed)
}

fn modified() -> notify::Result<Event> {
    event(
        EventKind::Modify(ModifyKind::Any),
        &[Path::new("/real/a.md")],
    )
}

#[tokio::test(start_paused = true)]
async fn a_burst_of_changes_is_looked_at_once_after_a_quiet_150_ms() {
    let (tx, handed) = gathering();
    for _ in 0..3 {
        tx.send(modified()).unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    tokio::time::sleep(Duration::from_millis(40)).await;
    assert!(handed.try_recv().is_err(), "handed on before it went quiet");
    tokio::time::sleep(Duration::from_millis(20)).await;
    assert_eq!(handed.try_recv().unwrap(), 3);
}

#[tokio::test(start_paused = true)]
async fn changes_that_never_go_quiet_are_still_looked_at_each_second() {
    let (tx, handed) = gathering();
    for _ in 0..25 {
        tx.send(modified()).unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(handed.try_iter().count(), 2);
}
