//! The app's own writes, moves and trashes, told where they happen: every
//! window hears of each at once, by the paths it follows them by, and the
//! watcher's echo of it says nothing.

use super::{hub, is_users, real, send, DiskChanged, FileChange, Kind, State};
use crate::disk::version::DiskState;
use crate::locks::locked;
use std::path::{Path, PathBuf};

/// The app made, moved or trashed `paths`: every window hears of it at
/// once, with where each now stands and the folders whose entries changed,
/// and the watcher's echo of it says nothing. Before the app runs (tests),
/// nothing.
pub(crate) fn announce(paths: &[&Path]) {
    tell(paths, true);
}

/// Every window reads the folders `dirs` again (a drive that stopped
/// answering answered).
pub(crate) fn announce_dirs(dirs: &[&str]) {
    send(DiskChanged {
        dirs: dirs.iter().map(|d| d.to_string()).collect(),
        ..DiskChanged::default()
    });
}

/// The app wrote `path`; `new`: it wasn't there before, so its folder has
/// an entry more.
pub(crate) fn announce_written(path: &Path, new: bool) {
    tell(&[path], new);
}

/// One announced path as it stands: looked at before the hub is held, so
/// a share that stops answering holds this call, never the hub.
pub(super) struct Told {
    pub(super) given: PathBuf,
    pub(super) at: Option<PathBuf>,
    pub(super) now: DiskState,
    /// Its folder, as the change left it.
    pub(super) dir: Option<DiskState>,
}

impl Told {
    pub(super) fn of(given: &Path) -> Told {
        Told {
            given: given.to_path_buf(),
            at: real(given),
            now: DiskState::of(given),
            dir: given.parent().map(DiskState::of),
        }
    }
}

fn tell(paths: &[&Path], entries: bool) {
    let Some(hub) = hub() else { return };
    let told: Vec<Told> = paths
        .iter()
        .filter(|p| is_users(p))
        .map(|p| Told::of(p))
        .collect();
    if told.is_empty() {
        return;
    }
    for t in &told {
        crate::disk::caches::changed(&t.given, entries);
    }
    let changed = locked(&hub.0).told(&told, entries);
    send(changed);
}

impl State {
    /// What windows hear of the app's own change at `told`, by the paths
    /// they follow; each noted as the app's own.
    pub(super) fn told(&mut self, told: &[Told], entries: bool) -> DiskChanged {
        let mut changed = DiskChanged::default();
        for t in told {
            let at = t.at.as_deref().unwrap_or(&t.given);
            if entries {
                changed.trees.extend(self.trees_holding(at));
                if let Some(dir) = at.parent() {
                    changed
                        .dirs
                        .extend(self.spelled(dir, Kind::Dir, t.given.parent()));
                }
            }
            changed.files.extend(
                self.spelled(at, Kind::File, Some(&t.given))
                    .into_iter()
                    .map(|path| FileChange {
                        path,
                        state: t.now.clone(),
                    }),
            );
            if t.at.is_some() {
                self.note_own(at, &t.now, t.dir.as_ref());
            }
        }
        for list in [&mut changed.trees, &mut changed.dirs] {
            list.sort();
            list.dedup();
        }
        changed
    }

    /// `at` as the windows follow it: as each gave it, or under the nearest
    /// folder one follows; else as the writer spelled it (`written`).
    fn spelled(&self, at: &Path, kind: Kind, written: Option<&Path>) -> Vec<String> {
        if let Some(f) = self.followed.get(&(at.to_path_buf(), kind)) {
            return f.given.iter().cloned().collect();
        }
        for above in at.ancestors().skip(1) {
            let Ok(rel) = at.strip_prefix(above) else {
                continue;
            };
            for kind in [Kind::Dir, Kind::Tree] {
                if let Some(f) = self.followed.get(&(above.to_path_buf(), kind)) {
                    return f
                        .given
                        .iter()
                        .map(|g| Path::new(g).join(rel).to_string_lossy().into_owned())
                        .collect();
                }
            }
        }
        written
            .map(|w| vec![w.to_string_lossy().into_owned()])
            .unwrap_or_default()
    }
}
