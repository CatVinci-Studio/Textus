use super::*;
use crate::disk::hub::announce::Told;
use crate::disk::hub::{Followed, State};
use notify::event::{AccessKind, CreateKind, ModifyKind, RemoveKind};
use std::sync::mpsc as std_mpsc;
use std::sync::{Arc, Mutex};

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
                in_sight: false,
            },
        );
    }
    state
}

/// What the hub sends for what the watcher touched, each path as it
/// stands now: a change of contents, or with `came`, a path the batch
/// brought into being.
fn sent_with(state: &mut State, paths: &[&Path], came: bool) -> DiskChanged {
    let looked: Vec<(PathBuf, Touch, DiskState)> = paths
        .iter()
        .map(|p| {
            let touch = Touch { entry: true, came };
            (p.to_path_buf(), touch, DiskState::of(p))
        })
        .collect();
    what_changed(state, &looked)
}

fn sent(state: &mut State, paths: &[&Path]) -> DiskChanged {
    sent_with(state, paths, false)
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
    // Each path once: whether an entry came or went there, and whether
    // the batch's first event there brought it into being.
    let a = dir.join("a.md");
    let made = || event(EventKind::Create(CreateKind::File), &[&a]);
    let gone = || event(EventKind::Remove(RemoveKind::File), &[&a]);
    let came = Touch {
        entry: true,
        came: true,
    };
    assert_eq!(touched(&[made(), gone()]), Some([(a.clone(), came)].into()));
    let went = Touch {
        entry: true,
        came: false,
    };
    assert_eq!(touched(&[gone(), made()]), Some([(a.clone(), went)].into()));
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
    state.told(&[Told::of(&doc)], false);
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
    state.told(&[Told::of(&own)], true);
    assert!(sent(&mut state, &[&own]).dirs.is_empty());
    // Removed by another app just after: news, however new the write.
    std::fs::remove_file(&own).unwrap();
    assert_eq!(
        sent(&mut state, &[&own]).dirs,
        vec!["/given/notes".to_string()]
    );
}

/// Windows' ReplaceFile puts a saved file's new text in its place by way
/// of a passing name of its own, made and gone again within the save: a
/// name that came and went in one batch changes no folder, index or tree.
#[test]
fn a_name_that_came_and_went_within_a_batch_changes_nothing() {
    let root = tempfile::tempdir().unwrap();
    let dir = std::fs::canonicalize(root.path()).unwrap();
    let doc = dir.join("doc.md");
    std::fs::write(&doc, "one").unwrap();
    let mut state = following(&dir, &doc);
    let tree = (dir.clone(), Kind::Tree);
    state.followed.insert(
        tree.clone(),
        Followed {
            given: ["/given/notes".to_string()].into(),
            seen: None,
            polled: false,
            remote: false,
            in_sight: false,
        },
    );
    let passing = dir.join("~RF1a2b.TMP");
    assert_eq!(
        sent_with(&mut state, &[&passing], true),
        DiskChanged::default()
    );
    // One gone that was there before the batch is news.
    assert_eq!(
        sent_with(&mut state, &[&passing], false).dirs,
        vec!["/given/notes".to_string()]
    );
}

/// FSEvents names a new file's later events as its making too: a file the
/// watcher saw come, then taken away in a later batch, did not pass.
#[test]
fn a_file_seen_made_and_later_removed_is_news_however_the_system_names_it() {
    let root = tempfile::tempdir().unwrap();
    let dir = std::fs::canonicalize(root.path()).unwrap();
    let doc = dir.join("doc.md");
    std::fs::write(&doc, "one").unwrap();
    let mut state = following(&dir, &doc);
    let new = dir.join("new.md");
    std::fs::write(&new, "x").unwrap();
    assert_eq!(sent_with(&mut state, &[&new], true).dirs.len(), 1);
    std::fs::remove_file(&new).unwrap();
    assert_eq!(
        sent_with(&mut state, &[&new], true).dirs,
        vec!["/given/notes".to_string()]
    );
}

/// The app renames a file away: the echo of its going is its own. Another
/// app later brings it back and takes it away again: both are news.
#[test]
fn the_apps_own_record_holds_only_while_the_file_stands_so() {
    let root = tempfile::tempdir().unwrap();
    let dir = std::fs::canonicalize(root.path()).unwrap();
    let doc = dir.join("doc.md");
    std::fs::write(&doc, "one").unwrap();
    let mut state = following(&dir, &doc);
    let a = dir.join("a.md");
    state.told(&[Told::of(&a)], true);
    assert!(sent(&mut state, &[&a]).dirs.is_empty());
    std::fs::write(&a, "back").unwrap();
    assert_eq!(sent(&mut state, &[&a]).dirs.len(), 1);
    std::fs::remove_file(&a).unwrap();
    assert_eq!(
        sent(&mut state, &[&a]).dirs,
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
    mpsc::Sender<notify::Result<Event>>,
    std_mpsc::Receiver<usize>,
) {
    let (tx, rx) = mpsc::channel(64);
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
        tx.try_send(modified()).unwrap();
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
        tx.try_send(modified()).unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(handed.try_iter().count(), 2);
}

/// The system's own watcher, in a real folder: what another app makes,
/// renames and removes reaches the tree, by the path it gave; the app's own
/// save and a file made and gone again at once (an app's passing file) do
/// not, and neither does a read.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_real_folder_reports_what_changed_and_no_passing_name() {
    let root = tempfile::tempdir().unwrap();
    let dir = std::fs::canonicalize(root.path()).unwrap();
    let doc = dir.join("doc.md");
    std::fs::write(&doc, "one").unwrap();
    let state = Arc::new(Mutex::new(following(&dir, &doc)));
    let (tx, rx) = mpsc::channel(QUEUED);
    let mut watcher = notify::recommended_watcher(move |event| {
        let _ = tx.try_send(event);
    })
    .unwrap();
    watcher.watch(&dir, RecursiveMode::NonRecursive).unwrap();
    let (out, sent) = std_mpsc::channel();
    let looking = state.clone();
    tokio::spawn(gather(rx, move |batch| {
        let _ = out.send(look_in(&looking, &batch, false));
    }));
    let folder = vec!["/given/notes".to_string()];
    let next_dirs = || loop {
        let changed: DiskChanged = sent.recv_timeout(Duration::from_secs(10)).unwrap();
        if !changed.is_empty() {
            return changed.dirs;
        }
    };
    let quiet = |sent: &std_mpsc::Receiver<DiskChanged>| {
        sent.recv_timeout(Duration::from_secs(1))
            .map_or(true, |c| c.is_empty())
    };
    // FSEvents may report what happened just before the watch began.
    tokio::time::sleep(Duration::from_millis(300)).await;
    while sent.try_recv().is_ok() {}

    let a = dir.join("a.md");
    std::fs::write(&a, "# A").unwrap();
    assert_eq!(next_dirs(), folder);
    std::fs::rename(&a, dir.join("b.md")).unwrap();
    assert_eq!(next_dirs(), folder);
    std::fs::remove_file(dir.join("b.md")).unwrap();
    assert_eq!(next_dirs(), folder);

    // An app's passing file, made and gone in one go.
    let passing = dir.join("4913");
    std::fs::write(&passing, "").unwrap();
    std::fs::remove_file(&passing).unwrap();
    assert!(quiet(&sent));

    // The app saves the document, announced as it lands.
    crate::atomic::write_sync(&doc, "two").unwrap();
    locked(&state).told(&[Told::of(&doc)], false);
    assert!(quiet(&sent));
    for entry in std::fs::read_dir(&dir).unwrap() {
        entry.unwrap().metadata().unwrap();
    }
    assert!(quiet(&sent));

    // A file another app made, taken away again a while later: news,
    // though FSEvents names its going a making too.
    let c = dir.join("c.md");
    std::fs::write(&c, "# C").unwrap();
    assert_eq!(next_dirs(), folder);
    tokio::time::sleep(Duration::from_millis(500)).await;
    std::fs::remove_file(&c).unwrap();
    assert_eq!(next_dirs(), folder);
}
