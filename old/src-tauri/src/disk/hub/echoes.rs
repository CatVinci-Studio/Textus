//! What the watcher reports that is no news: the echo of the app's own
//! write, and a path that came and went within one batch.

use super::{Kind, State};
use crate::disk::version::DiskState;
use std::path::Path;

impl State {
    /// `at` now stands at `now` by the app's own doing, its folder at `dir`.
    pub(crate) fn note_own(&mut self, at: &Path, now: &DiskState, dir: Option<&DiskState>) {
        if let Some(seen) = self.followed.get_mut(&(at.to_path_buf(), Kind::File)) {
            seen.seen = Some(now.clone());
        }
        if self.in_followed_folder(at) {
            self.own.insert(at.to_path_buf(), now.clone());
        }
        // The folder as the app's change left it, so its echo is no news.
        if let (Some(parent), Some(dir)) = (at.parent(), dir) {
            if let Some(folder) = self.followed.get_mut(&(parent.to_path_buf(), Kind::Dir)) {
                folder.seen = Some(dir.clone());
            }
        }
    }

    fn in_followed_folder(&self, path: &Path) -> bool {
        path.parent()
            .is_some_and(|dir| self.followed.contains_key(&(dir.to_path_buf(), Kind::Dir)))
    }

    /// Whether the watcher's change at `path`, now at `now`, is the app's
    /// own write as it left it. A record is good while the file stands so:
    /// once it differs, the record goes, and a later change back is news.
    #[cfg_attr(mobile, allow(dead_code))]
    pub(crate) fn echoes_own(&mut self, path: &Path, now: &DiskState) -> bool {
        match self.own.get(path) {
            Some(own) if own == now => true,
            Some(_) => {
                self.own.remove(path);
                false
            }
            None => false,
        }
    }

    /// Whether `path`, gone at the end of a batch whose first event there
    /// brought it into being (`came`), only passed: nothing a folder keeps
    /// changed. A path the watcher saw come in an earlier batch did not
    /// pass, though the system may name its going as a coming again
    /// (FSEvents keeps a new file's "created" on its later events).
    #[cfg_attr(mobile, allow(dead_code))]
    pub(crate) fn passed(&mut self, path: &Path, came: bool, now: &DiskState) -> bool {
        match now {
            DiskState::Gone => !self.came.remove(path) && came,
            DiskState::Present { .. } if came && self.in_followed_folder(path) => {
                self.came.insert(path.to_path_buf());
                false
            }
            _ => false,
        }
    }

    /// What was kept of the watcher's echoes for folders no longer followed.
    pub(super) fn let_go_of_echoes(&mut self) {
        let followed = std::mem::take(&mut self.followed);
        let kept = |path: &Path| {
            path.parent()
                .is_some_and(|dir| followed.contains_key(&(dir.to_path_buf(), Kind::Dir)))
        };
        self.own.retain(|path, _| kept(path));
        self.came.retain(|path| kept(path));
        self.followed = followed;
    }
}
