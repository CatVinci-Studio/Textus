//! The caches of what is on disk - a folder's file index, its ignore
//! rules, its conventions, a search's files, an index of the documents -
//! kept until the disk hub says what they hold changed, never for a
//! while: one place tells them all. The ignore rules, the conventions, the
//! file index and the searches are this crate's own; a cache above it
//! listens (`listen`).

use std::path::{Path, PathBuf};
use std::sync::RwLock;

/// A cache above this crate, told what to let go.
pub struct Listener {
    /// Something changed at the path; true: an entry came, went or was
    /// renamed there (not only its contents written).
    pub changed: fn(&Path, bool),
    /// What nothing reports may have changed anywhere outside these
    /// folders (none: anywhere at all).
    pub outside: fn(&[PathBuf]),
}

static LISTENERS: RwLock<Vec<Listener>> = RwLock::new(Vec::new());

/// Adds a cache to tell. A cache adds itself before it first keeps
/// anything, so one that holds nothing is never told.
pub fn listen(listener: Listener) {
    if let Ok(mut all) = LISTENERS.write() {
        all.push(listener);
    }
}

fn each(tell: impl Fn(&Listener)) {
    if let Ok(all) = LISTENERS.read() {
        all.iter().for_each(tell);
    }
}

/// Something changed at `path`; `entries`: an entry came, went or was
/// renamed there (not only its contents written).
pub fn changed(path: &Path, entries: bool) {
    crate::walk::forget_rules_at(path);
    crate::conventions::forget_at(path);
    crate::folder::forget_searches_under(path);
    if entries {
        crate::vault::forget_index_under(path);
    }
    each(|l| (l.changed)(path, entries));
}

/// The system lost track: anything may have changed.
pub fn everything() {
    crate::walk::forget_all_rules();
    crate::conventions::forget();
    crate::vault::forget_all_indexes();
    crate::folder::forget_searches_outside(&[]);
    each(|l| (l.outside)(&[]));
}

/// A window came back from another app: what nothing reports may have
/// changed - the ignore rules above the folders followed, and each folder
/// not inside one the system reports whole (`reported`).
pub fn unreported(reported: &[PathBuf]) {
    crate::walk::forget_all_rules();
    crate::conventions::forget();
    crate::vault::forget_indexes_outside(reported);
    crate::folder::forget_searches_outside(reported);
    each(|l| (l.outside)(reported));
}
