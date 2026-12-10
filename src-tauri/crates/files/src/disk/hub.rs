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
//! writes, moves and trashes, announced where they happen ([`announce`]).
//! A watcher's echo of the app's own write finds the file as the
//! announcement already left it, and says nothing: no clock decides what
//! is the app's own.

use super::version::DiskState;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, OnceLock};

mod announce;
mod echoes;
mod poll;
pub mod windows;

pub use announce::{announce, announce_dirs, announce_written};
pub use windows::{follow, window_back, window_gone};
#[cfg(desktop)]
mod watcher;

pub const EVENT: &str = "disk-changed";

/// What changed on disk. Shape shared with `DiskChanged` in
/// `src/platform/bindings/files.ts` (read by `src/platform/disk-changes.ts`).
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct DiskChanged {
    /// Folders whose entries may have changed, as a window gave them.
    pub dirs: Vec<String>,
    /// Files changed, and where each stands now.
    pub files: Vec<FileChange>,
    /// Folders followed whole (a window's open folder) that an entry came
    /// or went somewhere under: what indexes them is out of date.
    pub trees: Vec<String>,
    /// The system lost track: everything followed is to be read again.
    pub all: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct FileChange {
    pub path: String,
    pub state: DiskState,
}

impl DiskChanged {
    fn is_empty(&self) -> bool {
        self.dirs.is_empty() && self.files.is_empty() && self.trees.is_empty() && !self.all
    }
}

/// A followed folder (its entries), file (its contents) or folder whole
/// (an entry anywhere under it).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Kind {
    Dir,
    File,
    Tree,
}

/// One followed path: how the windows gave it, and where it stood when
/// last looked at (a folder's own version changes as entries come and go).
#[derive(Clone, Debug)]
pub struct Followed {
    pub given: BTreeSet<String>,
    pub seen: Option<DiskState>,
    /// Not reported by the system: looked at by the poll (a folder or a
    /// file), or told of as the window comes back to the front (a tree,
    /// too much to look at).
    pub polled: bool,
    /// On a volume where other machines' changes are never reported (a
    /// phone has no watcher: everything there is polled).
    #[cfg_attr(mobile, allow(dead_code))]
    pub remote: bool,
    /// On screen in a window: a folder its tree shows, a file its tab in
    /// front shows. Only what is in sight is polled.
    pub in_sight: bool,
}

/// What a window follows, as it gave it.
#[derive(Clone, Debug, Default, PartialEq)]
struct Want {
    dirs: BTreeSet<String>,
    files: BTreeSet<String>,
    trees: BTreeSet<String>,
    /// Of `files`, those on screen (their tabs in front).
    shown: BTreeSet<String>,
    /// The window is on screen (not minimised, the app not in the
    /// background).
    visible: bool,
}

#[derive(Default)]
pub struct State {
    wants: HashMap<String, Want>,
    /// Every path a window follows, by where it really is.
    pub followed: HashMap<(PathBuf, Kind), Followed>,
    /// Where the app's own writes in followed folders left each file: the
    /// watcher's echo of one finds it so and says nothing. Let go with
    /// its folder, or once the file stands otherwise.
    own: HashMap<PathBuf, DiskState>,
    /// Paths the watcher saw come into being in followed folders and found
    /// there: their going later is news, whatever the system's events say.
    came: HashSet<PathBuf>,
    /// Each given path's real place, looked up once: on a slow share a
    /// lookup is several round trips, and the tree sends every open
    /// folder at each fold. One not found is looked up again when next
    /// given (a share mounted later).
    places: HashMap<String, Place>,
    #[cfg(desktop)]
    watch: Option<watcher::Watch>,
}

/// Where a given path really is, and whether the system reports what
/// other machines change there (a network drive's volume doesn't).
#[derive(Clone, Debug)]
pub struct Place {
    pub at: PathBuf,
    pub remote: bool,
}

impl Place {
    fn of(given: &str) -> Option<Place> {
        let at = real(Path::new(given))?;
        let remote = crate::network_fs::is_network(&at);
        Some(Place { at, remote })
    }
}

/// The hub: one for the app.
#[derive(Default)]
pub struct Hub(pub Mutex<State>);

static HUB: LazyLock<Hub> = LazyLock::new(Hub::default);

/// What the hub needs of the app it runs in.
pub struct Host {
    /// The app's own folders (settings, drafts, caches): what it writes
    /// there is no one's news.
    pub own_dirs: Vec<PathBuf>,
    /// Tells every window what changed (the app's `disk-changed` event).
    pub send: Box<dyn Fn(DiskChanged) + Send + Sync>,
    /// Whether the window `label` is still open.
    pub window_open: Box<dyn Fn(&str) -> bool + Send + Sync>,
}

/// Where `path` really is (links followed; one not there yet by its
/// folder's real path).
fn real(path: &Path) -> Option<PathBuf> {
    crate::atomic::real_path(path)
}

/// How the hub reaches the windows, once the app is running.
static HOST: OnceLock<Host> = OnceLock::new();

/// Starts the hub for the app: from here on what changes is sent, and
/// what isn't reported is polled.
pub fn start(host: Host) {
    if HOST.set(host).is_ok() {
        poll::start();
    }
}

fn is_users(path: &Path) -> bool {
    HOST.get()
        .is_none_or(|host| !host.own_dirs.iter().any(|dir| path.starts_with(dir)))
}

fn send(changed: DiskChanged) {
    if changed.is_empty() {
        return;
    }
    if let Some(host) = HOST.get() {
        (host.send)(changed);
    }
}

/// The hub, once the app has started it.
fn hub() -> Option<&'static Hub> {
    HOST.get().map(|_| &*HUB)
}

impl State {
    /// What looking at `paths` again found different from what was seen,
    /// each folder or file as the windows gave it. `looked`: where each
    /// stands now.
    pub fn differences(&mut self, looked: &[(PathBuf, Kind, DiskState)]) -> DiskChanged {
        let mut changed = DiskChanged::default();
        for (path, kind, now) in looked {
            let Some(followed) = self.followed.get_mut(&(path.clone(), *kind)) else {
                continue;
            };
            // A folder's first look is where its changes are told from. A
            // file's is news: it may have changed since its tab read it,
            // and the tab tells by the version it holds.
            let first = followed.seen.is_none();
            if followed.seen.as_ref() == Some(now) {
                continue;
            }
            followed.seen = Some(now.clone());
            if first && *kind != Kind::File {
                continue;
            }
            match kind {
                Kind::Tree => {}
                Kind::Dir => {
                    super::caches::changed(path, true);
                    changed.dirs.extend(followed.given.iter().cloned());
                }
                Kind::File => {
                    // Found by a poll (another machine's write on a network
                    // drive): what holds its contents is out of date too.
                    super::caches::changed(path, false);
                    changed
                        .files
                        .extend(followed.given.iter().map(|given| FileChange {
                            path: given.clone(),
                            state: now.clone(),
                        }))
                }
            }
        }
        changed
    }

    /// Every followed path as the windows gave it: for "read it all again".
    #[cfg_attr(mobile, allow(dead_code))]
    pub fn everything(&self) -> DiskChanged {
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

    /// The followed trees `path` is under, as the windows gave them, where
    /// it is in what lists their files (not in `.git`, `node_modules`...).
    pub fn trees_holding(&self, path: &Path) -> Vec<String> {
        self.followed
            .iter()
            .filter(|((at, kind), _)| {
                *kind == Kind::Tree
                    && path
                        .strip_prefix(at)
                        .is_ok_and(|rel| !crate::walk::outside_every_walk(rel))
            })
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
                let Some(place) = self.places.get(given) else {
                    continue;
                };
                let key = (place.at.clone(), kind);
                let was = self.followed.get(&key);
                let entry = next.entry(key).or_insert_with(|| Followed {
                    given: BTreeSet::new(),
                    seen: was.and_then(|w| w.seen.clone()),
                    polled: true,
                    remote: place.remote,
                    in_sight: false,
                });
                entry.given.insert(given.clone());
                entry.in_sight |= want.visible
                    && match kind {
                        Kind::File => want.shown.contains(given),
                        Kind::Dir => true,
                        Kind::Tree => false,
                    };
            }
        }
        self.followed = next;
        self.let_go_of_echoes();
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

#[cfg(test)]
mod tests;
