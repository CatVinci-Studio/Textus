//! The one owner of what the app follows on disk, and the one stream of
//! what changed there (`disk-changed`, to every window).
//!
//! Each window says what it follows - the tree's open folders, its tabs'
//! files - in one call holding the whole set ([`disk_follow`]); the hub
//! keeps, for every followed path, where it stood when last looked at.
//! Three things look again, and each says only what differs from that:
//! the system's watcher, where it reports what happens on a volume
//! (`watcher.rs`); a backend poll, where it doesn't (another machine's
//! changes on a network drive, a phone; `poll.rs`); and the app's own
//! writes, moves and trashes, announced where they happen ([`announce`])
//! with the window they were for. A watcher's echo of the app's own write
//! finds the file as the announcement already left it, and says nothing:
//! no clock decides what is the app's own.

use super::version::DiskState;
use crate::locks::locked;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{Emitter, Manager};

mod poll;
#[cfg(desktop)]
mod watcher;

pub(crate) const EVENT: &str = "disk-changed";

/// What changed on disk. Shape shared with `DiskChanged` in
/// `src/platform/bindings/files.ts` (read by `src/platform/disk-changes.ts`).
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
pub struct DiskChanged {
    /// Folders whose entries may have changed, as a window gave them.
    pub(crate) dirs: Vec<String>,
    /// Files changed, and where each stands now.
    pub(crate) files: Vec<FileChange>,
    /// Folders followed whole (a window's open folder) that an entry came
    /// or went somewhere under: what indexes them is out of date.
    pub(crate) trees: Vec<String>,
    /// The system lost track: everything followed is to be read again.
    pub(crate) all: bool,
    /// The window whose write it was; none for another app's change, or
    /// the app's own with no window behind it.
    pub(crate) origin: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
pub struct FileChange {
    pub(crate) path: String,
    pub(crate) state: DiskState,
}

impl DiskChanged {
    fn is_empty(&self) -> bool {
        self.dirs.is_empty() && self.files.is_empty() && self.trees.is_empty() && !self.all
    }
}

/// A followed folder (its entries), file (its contents) or folder whole
/// (an entry anywhere under it).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Kind {
    Dir,
    File,
    Tree,
}

/// One followed path: how the windows gave it, and where it stood when
/// last looked at (a folder's own version changes as entries come and go).
#[derive(Clone, Debug)]
pub(crate) struct Followed {
    pub(crate) given: BTreeSet<String>,
    pub(crate) seen: Option<DiskState>,
    /// Not reported by the system: looked at by the poll (a folder or a
    /// file), or told of as the window comes back to the front (a tree,
    /// too much to look at).
    pub(crate) polled: bool,
    /// On a volume where other machines' changes are never reported (a
    /// phone has no watcher: everything there is polled).
    #[cfg_attr(mobile, allow(dead_code))]
    pub(crate) remote: bool,
}

/// What a window follows, as it gave it.
#[derive(Clone, Debug, Default, PartialEq)]
struct Want {
    dirs: BTreeSet<String>,
    files: BTreeSet<String>,
    trees: BTreeSet<String>,
}

#[derive(Default)]
pub(crate) struct State {
    wants: HashMap<String, Want>,
    /// Every path a window follows, by where it really is.
    pub(crate) followed: HashMap<(PathBuf, Kind), Followed>,
    /// Where the app's own writes in followed folders left each file: the
    /// watcher's echo of one finds it so and says nothing. Let go with
    /// its folder.
    own: HashMap<PathBuf, DiskState>,
    /// Each given path's real place, looked up once: on a slow share a
    /// lookup is several round trips, and the tree sends every open
    /// folder at each fold.
    places: HashMap<String, Option<Place>>,
    #[cfg(desktop)]
    watch: Option<watcher::Watch>,
}

/// Where a given path really is, and whether the system reports what
/// other machines change there (a network drive's volume doesn't).
#[derive(Clone, Debug)]
pub(crate) struct Place {
    pub(crate) at: PathBuf,
    pub(crate) remote: bool,
}

impl Place {
    fn of(given: &str) -> Option<Place> {
        let at = real(Path::new(given))?;
        let remote = crate::network_fs::is_network(&at);
        Some(Place { at, remote })
    }
}

/// The hub, managed by the app.
#[derive(Default)]
pub struct Hub(pub(crate) Mutex<State>);

/// Where `path` really is (links followed; one not there yet by its
/// folder's real path).
fn real(path: &Path) -> Option<PathBuf> {
    crate::atomic::real_path(path)
}

/// How the hub reaches the windows, once the app is running.
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
/// The app's own folders (settings, drafts, caches): what it writes there
/// is no one's news.
static OWN: OnceLock<Vec<PathBuf>> = OnceLock::new();

pub(crate) fn start(app: &tauri::AppHandle) {
    use crate::app_dirs::AppDirs;
    let path = app.path();
    let own = [
        path.own_config_dir(),
        path.own_data_dir(),
        path.own_cache_dir(),
    ];
    let _ = OWN.set(own.into_iter().flatten().collect());
    let _ = APP.set(app.clone());
    poll::start(app.clone());
}

fn is_users(path: &Path) -> bool {
    OWN.get()
        .is_none_or(|own| !own.iter().any(|dir| path.starts_with(dir)))
}

fn send(changed: DiskChanged) {
    if changed.is_empty() {
        return;
    }
    if let Some(app) = APP.get() {
        let _ = app.emit(EVENT, changed);
    }
}

fn hub() -> Option<tauri::State<'static, Hub>> {
    APP.get()?.try_state::<Hub>()
}

/// The app made, moved or trashed `paths`: every window hears of it at
/// once, with where each now stands and the folders whose entries changed,
/// and the watcher's echo of it says nothing. Before the app runs (tests),
/// nothing.
pub(crate) fn announce(paths: &[&Path], origin: Option<&str>) {
    tell(paths, origin, true);
}

/// Every window reads the folders `dirs` again (a drive that stopped
/// answering answered).
pub(crate) fn announce_dirs(dirs: &[&str]) {
    send(DiskChanged {
        dirs: dirs.iter().map(|d| d.to_string()).collect(),
        ..DiskChanged::default()
    });
}

/// The app wrote `path` (for the window `origin` when one asked); `new`:
/// it wasn't there before, so its folder has an entry more.
pub(crate) fn announce_written(path: &Path, origin: Option<&str>, new: bool) {
    tell(&[path], origin, new);
}

fn tell(paths: &[&Path], origin: Option<&str>, entries: bool) {
    let Some(hub) = hub() else { return };
    let mut changed = DiskChanged {
        origin: origin.map(str::to_string),
        ..DiskChanged::default()
    };
    let paths: Vec<&&Path> = paths.iter().filter(|p| is_users(p)).collect();
    if paths.is_empty() {
        return;
    }
    let mut state = locked(&hub.0);
    for path in paths {
        super::caches::changed(path, entries);
        if entries {
            changed.trees.extend(state.trees_holding(path));
        }
        let now = DiskState::of(path);
        let given = path.to_string_lossy().into_owned();
        if let Some(dir) = path.parent().filter(|_| entries) {
            changed.dirs.push(dir.to_string_lossy().into_owned());
        }
        if let Some(at) = real(path) {
            state.note_own(&at, &now);
        }
        changed.files.push(FileChange {
            path: given,
            state: now,
        });
    }
    drop(state);
    send(changed);
}

impl State {
    /// `at` now stands at `now` by the app's own doing.
    fn note_own(&mut self, at: &Path, now: &DiskState) {
        if let Some(seen) = self.followed.get_mut(&(at.to_path_buf(), Kind::File)) {
            seen.seen = Some(now.clone());
        }
        let in_followed = at
            .parent()
            .is_some_and(|dir| self.followed.contains_key(&(dir.to_path_buf(), Kind::Dir)));
        if in_followed {
            self.own.insert(at.to_path_buf(), now.clone());
        }
        // The folder as the app's change left it, so its echo is no news.
        if let Some(dir) = at.parent() {
            if let Some(folder) = self.followed.get_mut(&(dir.to_path_buf(), Kind::Dir)) {
                folder.seen = Some(DiskState::of(dir));
            }
        }
    }

    /// What looking at `paths` again found different from what was seen,
    /// each folder or file as the windows gave it. `looked`: where each
    /// stands now.
    pub(crate) fn differences(&mut self, looked: &[(PathBuf, Kind, DiskState)]) -> DiskChanged {
        let mut changed = DiskChanged::default();
        for (path, kind, now) in looked {
            let Some(followed) = self.followed.get_mut(&(path.clone(), *kind)) else {
                continue;
            };
            // The first look is where its changes are told from: no news.
            let first = followed.seen.is_none();
            if followed.seen.as_ref() == Some(now) {
                continue;
            }
            followed.seen = Some(now.clone());
            if first {
                continue;
            }
            match kind {
                Kind::Tree => {}
                Kind::Dir => {
                    super::caches::changed(path, true);
                    changed.dirs.extend(followed.given.iter().cloned());
                }
                Kind::File => changed
                    .files
                    .extend(followed.given.iter().map(|given| FileChange {
                        path: given.clone(),
                        state: now.clone(),
                    })),
            }
        }
        changed
    }

    /// Whether a change the watcher reported at `path`, now at `now`, is
    /// the app's own write as it left it.
    #[cfg_attr(mobile, allow(dead_code))]
    pub(crate) fn is_own(&self, path: &Path, now: &DiskState) -> bool {
        self.own.get(path) == Some(now)
    }

    /// Every followed path as the windows gave it: for "read it all again".
    #[cfg_attr(mobile, allow(dead_code))]
    pub(crate) fn everything(&self) -> DiskChanged {
        super::caches::everything();
        let mut changed = DiskChanged {
            all: true,
            ..DiskChanged::default()
        };
        for ((_, kind), followed) in &self.followed {
            match kind {
                Kind::Dir => changed.dirs.extend(followed.given.iter().cloned()),
                Kind::Tree => changed.trees.extend(followed.given.iter().cloned()),
                Kind::File => {}
            }
        }
        changed
    }

    /// The followed trees `path` is under, as the windows gave them.
    pub(crate) fn trees_holding(&self, path: &Path) -> Vec<String> {
        self.followed
            .iter()
            .filter(|((at, kind), _)| *kind == Kind::Tree && path.starts_with(at))
            .flat_map(|(_, f)| f.given.iter().cloned())
            .collect()
    }

    /// Follows what every window wants, places looked up already; the
    /// system watches what it can report.
    fn refollow(&mut self) {
        let mut next: HashMap<(PathBuf, Kind), Followed> = HashMap::new();
        for want in self.wants.values() {
            let wanted = want
                .dirs
                .iter()
                .map(|d| (d, Kind::Dir))
                .chain(want.files.iter().map(|f| (f, Kind::File)))
                .chain(want.trees.iter().map(|t| (t, Kind::Tree)));
            for (given, kind) in wanted {
                let Some(Some(place)) = self.places.get(given) else {
                    continue;
                };
                let key = (place.at.clone(), kind);
                let was = self.followed.get(&key);
                let entry = next.entry(key).or_insert_with(|| Followed {
                    given: BTreeSet::new(),
                    seen: was.and_then(|w| w.seen.clone()),
                    polled: true,
                    remote: place.remote,
                });
                entry.given.insert(given.clone());
            }
        }
        self.followed = next;
        let followed = &self.followed;
        self.own.retain(|path, _| {
            path.parent()
                .is_some_and(|dir| followed.contains_key(&(dir.to_path_buf(), Kind::Dir)))
        });
        let given: BTreeSet<&String> = self
            .wants
            .values()
            .flat_map(|w| w.dirs.iter().chain(w.files.iter()).chain(w.trees.iter()))
            .collect();
        self.places.retain(|path, _| given.contains(path));
        #[cfg(desktop)]
        watcher::rewatch(self);
    }
}

/// Follows `dirs` (the tree's open folders), `files` (the tabs' files)
/// and `trees` (the window's open folder, whole: what indexes it) for this
/// window, in place of what it followed before; none stops. The
/// window sends one call at a time (`src/platform/disk-changes.ts`), so
/// the last one is the set it wants. Where something can't be watched it
/// is polled here: the window keeps no timer. Off the async runtime:
/// finding where a path really is can wait on a slow share.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn disk_follow(
    window: tauri::WebviewWindow,
    dirs: Vec<String>,
    files: Vec<String>,
    trees: Vec<String>,
) -> Result<(), String> {
    let app = window.app_handle().clone();
    let label = window.label().to_string();
    let want = Want {
        dirs: dirs.into_iter().collect(),
        files: files.into_iter().collect(),
        trees: trees.into_iter().collect(),
    };
    tauri::async_runtime::spawn_blocking(move || follow(&app, &label, want))
        .await
        .map_err(|e| e.to_string())
}

fn follow(app: &tauri::AppHandle, label: &str, want: Want) {
    let Some(hub) = app.try_state::<Hub>() else {
        return;
    };
    // A window destroyed meanwhile would keep a set nothing ends.
    if app.get_webview_window(label).is_none() {
        return;
    }
    // Each new path's place, looked up without holding the hub.
    let new: Vec<String> = {
        let state = locked(&hub.0);
        want.dirs
            .iter()
            .chain(want.files.iter())
            .chain(want.trees.iter())
            .filter(|p| !state.places.contains_key(*p))
            .cloned()
            .collect()
    };
    let found: Vec<(String, Option<Place>)> = new
        .into_iter()
        .map(|given| {
            let place = Place::of(&given);
            (given, place)
        })
        .collect();
    let mut state = locked(&hub.0);
    state.places.extend(found);
    if want == Want::default() {
        state.wants.remove(label);
    } else {
        state.wants.insert(label.to_string(), want);
    }
    state.refollow();
    let unseen: Vec<(PathBuf, Kind)> = state
        .followed
        .iter()
        .filter(|((_, kind), f)| *kind != Kind::Tree && f.seen.is_none())
        .map(|(key, _)| key.clone())
        .collect();
    drop(state);
    // Where each new one stands, the baseline its changes are told from:
    // looked at as the poll looks, so a drive that doesn't answer holds
    // one thread for the path, never this call.
    poll::look_at(unseen);
}

/// Looks again now at what this window follows (it came to the front, a
/// tab came forward): what differs is sent as any change is. Cheap: one
/// look per path. What nothing reported meanwhile - above the folders
/// followed, under a tree the system doesn't report whole - is taken as
/// changed: the caches let it go, and the window hears of its trees.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn disk_look_again(window: tauri::WebviewWindow) -> Result<(), String> {
    let app = window.app_handle().clone();
    let label = window.label().to_string();
    let Some(hub) = app.try_state::<Hub>() else {
        return Ok(());
    };
    super::caches::everything();
    let (paths, trees): (Vec<(PathBuf, Kind)>, Vec<String>) = {
        let state = locked(&hub.0);
        let Some(want) = state.wants.get(&label) else {
            return Ok(());
        };
        let mine: BTreeSet<&String> = want.files.iter().chain(want.dirs.iter()).collect();
        let paths = state
            .followed
            .iter()
            .filter(|((_, kind), f)| {
                *kind != Kind::Tree && f.given.iter().any(|g| mine.contains(g))
            })
            .map(|(key, _)| key.clone())
            .collect();
        let trees = state
            .followed
            .iter()
            .filter(|((_, kind), f)| *kind == Kind::Tree && f.polled)
            .flat_map(|(_, f)| f.given.iter().filter(|g| want.trees.contains(*g)).cloned())
            .collect();
        (paths, trees)
    };
    poll::look_at(paths);
    send(DiskChanged {
        trees,
        ..DiskChanged::default()
    });
    Ok(())
}

/// A window closed: what it followed is let go.
#[cfg_attr(mobile, allow(dead_code))]
pub(crate) fn window_gone(app: &tauri::AppHandle, label: &str) {
    if let Some(hub) = app.try_state::<Hub>() {
        let mut state = locked(&hub.0);
        if state.wants.remove(label).is_some() {
            state.refollow();
        }
    }
}

#[cfg(test)]
mod tests;
