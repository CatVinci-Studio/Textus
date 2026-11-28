//! The disk calls a folder listing makes, in one place so tests can count
//! them: on a network drive each is a round trip, and the count is the cost.

use std::path::Path;

#[cfg(test)]
pub(crate) use counting::{counted, one_at_a_time, Counts};

pub(crate) fn read_dir(path: &Path) -> std::io::Result<std::fs::ReadDir> {
    note(path, Op::DirRead);
    std::fs::read_dir(path)
}

pub(crate) fn metadata(path: &Path) -> std::io::Result<std::fs::Metadata> {
    note(path, Op::Stat);
    std::fs::metadata(path)
}

/// Free on Windows, which hands it over with the directory read; a stat of
/// its own elsewhere.
pub(crate) fn entry_metadata(entry: &std::fs::DirEntry) -> std::io::Result<std::fs::Metadata> {
    if !cfg!(windows) {
        note(&entry.path(), Op::Stat);
    }
    entry.metadata()
}

pub(crate) fn read(path: &Path) -> std::io::Result<Vec<u8>> {
    note(path, Op::Open);
    std::fs::read(path)
}

#[cfg_attr(not(test), allow(dead_code))]
#[derive(Clone, Copy)]
enum Op {
    DirRead,
    Stat,
    Open,
}

#[cfg(not(test))]
#[inline(always)]
fn note(_path: &Path, _op: Op) {}

#[cfg(test)]
use counting::note;

#[cfg(test)]
mod counting {
    use super::Op;
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;

    /// The disk calls made under one folder.
    #[derive(Clone, Copy, Debug, Default, PartialEq)]
    pub(crate) struct Counts {
        pub dir_reads: usize,
        pub stats: usize,
        pub opens: usize,
    }

    /// Each counting test's folder: tests run side by side, each counting
    /// only the calls under its own.
    static SCOPES: Mutex<Vec<(PathBuf, Counts)>> = Mutex::new(Vec::new());

    pub(super) fn note(path: &Path, op: Op) {
        let mut scopes = SCOPES.lock().unwrap_or_else(|e| e.into_inner());
        for (root, counts) in scopes.iter_mut() {
            if path.starts_with(root.as_path()) {
                match op {
                    Op::DirRead => counts.dir_reads += 1,
                    Op::Stat => counts.stats += 1,
                    Op::Open => counts.opens += 1,
                }
            }
        }
    }

    static ALONE: Mutex<()> = Mutex::new(());

    /// Held by a test that counts calls or makes every cached rule stale:
    /// the one would see the other's work.
    pub(crate) fn one_at_a_time() -> std::sync::MutexGuard<'static, ()> {
        ALONE.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The calls `run` makes under `root`.
    pub(crate) fn counted(root: &Path, run: impl FnOnce()) -> Counts {
        SCOPES
            .lock()
            .unwrap()
            .push((root.to_path_buf(), Counts::default()));
        run();
        let mut scopes = SCOPES.lock().unwrap();
        let at = scopes.iter().position(|(r, _)| r == root).unwrap();
        scopes.remove(at).1
    }
}
