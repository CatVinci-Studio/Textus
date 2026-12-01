//! The system's watcher, for what it reports. On macOS and Linux each
//! followed folder (and each followed file's folder) is watched alone, not
//! what is below it: `.git` or a folded folder costs nothing. On Windows a
//! watched folder holds a handle that keeps every folder above it from
//! being renamed, moved or trashed, so the topmost one is watched whole
//! instead and only followed paths' changes are kept. A folder followed
//! whole (a window's open folder) is watched whole where the system
//! reports a whole folder from one watch (FSEvents, ReadDirectoryChangesW);
//! Linux's inotify needs a watch per folder below, `.git` and
//! `node_modules` too, so there it is not, and the hub tells of it as the
//! window comes back instead. Changes are gathered until 150 ms pass with
//! none (a second at most), then looked at.

use super::{send, Kind, State};
use crate::disk::version::DiskState;
use crate::locks::locked;
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::mpsc;

/// Quiet this long, the changes gathered are looked at.
const QUIET: Duration = Duration::from_millis(150);
/// A change that never goes quiet (a checkout, a sync) is still looked at
/// this often.
const MOST: Duration = Duration::from_secs(1);

pub(crate) struct Watch {
    watcher: RecommendedWatcher,
    /// What the system watches, and how.
    watched: HashMap<PathBuf, RecursiveMode>,
}

/// Watching a folder whole, its followed folders' changes picked out:
/// where a watch holds the folder open (Windows).
const WATCH_WHOLE: bool = cfg!(windows);

/// What the system watches for the folders `dirs`: each alone, or with
/// `whole`, the topmost ones with all below them.
pub(super) fn watch_plan<'a>(
    dirs: impl Iterator<Item = &'a PathBuf> + Clone,
    whole: bool,
) -> HashMap<PathBuf, RecursiveMode> {
    if !whole {
        return dirs
            .map(|d| (d.clone(), RecursiveMode::NonRecursive))
            .collect();
    }
    let all = dirs.clone();
    dirs.filter(|d| !all.clone().any(|o| o != *d && d.starts_with(o)))
        .map(|d| (d.clone(), RecursiveMode::Recursive))
        .collect()
}

/// Whether the system reports a whole folder from one watch.
const TREES_REPORTED: bool = cfg!(any(target_os = "macos", windows));

/// Whether an event can be an entry coming, going or renamed, not only a
/// file's contents written.
fn entries(kind: &EventKind) -> bool {
    use notify::event::ModifyKind;
    !matches!(
        kind,
        EventKind::Modify(ModifyKind::Data(_) | ModifyKind::Metadata(_))
    )
}

/// What a batch of the watcher's events touched: each path, and whether an
/// entry came, went or was renamed there; None when the system lost track.
/// Reads touch nothing; the temp file a save renames into place (named by
/// the app's own writer) is the save's.
pub(super) fn touched(events: &[notify::Result<Event>]) -> Option<BTreeMap<PathBuf, bool>> {
    let mut paths = BTreeMap::new();
    for event in events {
        let event = match event {
            Ok(event) if !event.need_rescan() => event,
            _ => return None,
        };
        if matches!(event.kind, EventKind::Access(_)) {
            continue;
        }
        for path in event
            .paths
            .iter()
            .filter(|p| !crate::atomic::is_temp_name(p))
        {
            *paths.entry(path.clone()).or_insert(false) |= entries(&event.kind);
        }
    }
    Some(paths)
}

/// The system's events waiting to be gathered, at most: a burst faster
/// than they are read (a large checkout, a sync) can't grow memory.
const QUEUED: usize = 4096;

/// Starts the app's watcher, its events gathered and looked at. Past
/// `QUEUED` an event is dropped and marked lost: what was dropped can't be
/// told apart, so the next batch reads everything followed again.
fn start() -> notify::Result<Watch> {
    let (tx, rx) = mpsc::channel(QUEUED);
    let lost = Arc::new(AtomicBool::new(false));
    let dropped = lost.clone();
    let watcher = notify::recommended_watcher(move |event| {
        if let Err(mpsc::error::TrySendError::Full(_)) = tx.try_send(event) {
            dropped.store(true, Ordering::Relaxed);
        }
    })?;
    tauri::async_runtime::spawn(gather(rx, move |batch| {
        let lost = lost.swap(false, Ordering::Relaxed);
        tauri::async_runtime::spawn_blocking(move || look(batch, lost));
    }));
    Ok(Watch {
        watcher,
        watched: HashMap::new(),
    })
}

/// Gathers events until 150 ms pass with none (or a second in all), then
/// hands them on. Ends when the watcher is dropped.
pub(super) async fn gather(
    mut events: mpsc::Receiver<notify::Result<Event>>,
    mut hand_on: impl FnMut(Vec<notify::Result<Event>>),
) {
    loop {
        let Some(first) = events.recv().await else {
            return;
        };
        let mut batch = vec![first];
        let started = tokio::time::Instant::now();
        loop {
            let until = (tokio::time::Instant::now() + QUIET).min(started + MOST);
            match tokio::time::timeout_at(until, events.recv()).await {
                Ok(Some(event)) => batch.push(event),
                Ok(None) | Err(_) => break,
            }
        }
        hand_on(batch);
    }
}

/// Looks at what a batch touched, and sends what differs; `lost`: events
/// were dropped, so everything followed is read again.
fn look(batch: Vec<notify::Result<Event>>, lost: bool) {
    let Some(hub) = super::hub() else { return };
    let Some(paths) = touched(&batch).filter(|_| !lost) else {
        let everything = locked(&hub.0).everything();
        send(everything);
        return;
    };
    let looked: Vec<(PathBuf, DiskState)> = paths
        .keys()
        .map(|p| (p.clone(), DiskState::of(p)))
        .collect();
    let changed = {
        let mut state = locked(&hub.0);
        let (looks, folders) = what_changed(&state, &looked);
        let mut changed = state.differences(&looks);
        for ((path, entry), (_, now)) in paths.iter().zip(&looked) {
            if state.is_own(path, now) {
                continue;
            }
            crate::disk::caches::changed(path, *entry);
            if *entry {
                changed.trees.extend(state.trees_holding(path));
            }
        }
        changed.trees.sort();
        changed.trees.dedup();
        for dir in folders {
            if let Some(f) = state.followed.get_mut(&(dir, Kind::Dir)) {
                changed.dirs.extend(f.given.iter().cloned());
            }
        }
        changed
    };
    send(changed);
}

/// Of the paths the watcher touched (each as it stands now): the followed
/// ones to compare with what was seen, and the followed folders an entry
/// came, went or changed in - not the app's own write as it left it.
pub(super) fn what_changed(
    state: &State,
    looked: &[(PathBuf, DiskState)],
) -> (Vec<(PathBuf, Kind, DiskState)>, BTreeSet<PathBuf>) {
    let mut looks = Vec::new();
    let mut folders = BTreeSet::new();
    for (path, now) in looked {
        for kind in [Kind::File, Kind::Dir] {
            if state.followed.contains_key(&(path.clone(), kind)) {
                looks.push((path.clone(), kind, now.clone()));
            }
        }
        let Some(dir) = path.parent() else { continue };
        if state.followed.contains_key(&(dir.to_path_buf(), Kind::Dir)) && !state.is_own(path, now)
        {
            folders.insert(dir.to_path_buf());
        }
    }
    (looks, folders)
}

/// The system watches what is followed and reports changes (not on a
/// network drive, whose other machines' changes it never reports); what
/// it can't watch is polled.
pub(super) fn rewatch(state: &mut State) {
    let mut dirs: BTreeSet<PathBuf> = BTreeSet::new();
    let mut trees: BTreeSet<PathBuf> = BTreeSet::new();
    for ((path, kind), followed) in &state.followed {
        if followed.remote {
            continue;
        }
        match kind {
            Kind::Dir => dirs.insert(path.clone()),
            Kind::File => dirs.insert(path.parent().map(Path::to_path_buf).unwrap_or_default()),
            Kind::Tree if TREES_REPORTED => trees.insert(path.clone()),
            Kind::Tree => false,
        };
    }
    dirs.remove(Path::new(""));
    let mut plan = watch_plan(dirs.iter(), WATCH_WHOLE);
    // A folder inside one watched whole needs no watch of its own.
    for tree in watch_plan(trees.iter(), true).into_keys() {
        plan.retain(|d, _| !d.starts_with(&tree));
        plan.insert(tree, RecursiveMode::Recursive);
    }
    if state.watch.is_none() && !plan.is_empty() {
        state.watch = start().ok();
    }
    let mut live: HashMap<PathBuf, RecursiveMode> = HashMap::new();
    if let Some(watch) = state.watch.as_mut() {
        let gone: Vec<PathBuf> = watch
            .watched
            .iter()
            .filter(|(path, mode)| plan.get(*path) != Some(*mode))
            .map(|(path, _)| path.clone())
            .collect();
        for path in gone {
            let _ = watch.watcher.unwatch(&path);
            watch.watched.remove(&path);
        }
        for (path, mode) in plan {
            if watch.watched.contains_key(&path) || watch.watcher.watch(&path, mode).is_ok() {
                watch.watched.insert(path, mode);
            }
        }
        live = watch.watched.clone();
    }
    let covered = |dir: &Path| {
        live.iter()
            .any(|(w, mode)| w == dir || (*mode == RecursiveMode::Recursive && dir.starts_with(w)))
    };
    for ((path, kind), followed) in state.followed.iter_mut() {
        let dir = match kind {
            Kind::Dir | Kind::Tree => path.as_path(),
            Kind::File => path.parent().unwrap_or(path),
        };
        followed.polled = followed.remote || !covered(dir);
    }
}

#[cfg(test)]
#[path = "watcher_tests.rs"]
mod tests;
