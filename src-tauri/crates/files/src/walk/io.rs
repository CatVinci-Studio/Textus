//! The disk calls a folder listing makes, in one place so tests can count
//! them: on a network drive each is a round trip, and the count is the cost.
//! A debug build can make each one slow, as a network drive is
//! (TEXTUS_DEV_DISK_LATENCY_MS): what it costs measured on any disk.

use std::path::Path;

#[cfg(debug_assertions)]
static LATENCY_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(u64::MAX);

/// The round trip each call waits in a debug build; 0 for none.
#[cfg(all(any(test, feature = "test-kit"), debug_assertions))]
pub fn set_latency_ms(ms: u64) {
    LATENCY_MS.store(ms, std::sync::atomic::Ordering::Relaxed);
}

/// One round trip to the disk: waited out in a debug build asked to.
#[cfg(debug_assertions)]
pub fn round_trip() {
    use std::sync::atomic::Ordering;
    let mut ms = LATENCY_MS.load(Ordering::Relaxed);
    if ms == u64::MAX {
        ms = std::env::var("TEXTUS_DEV_DISK_LATENCY_MS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        LATENCY_MS.store(ms, Ordering::Relaxed);
    }
    if ms > 0 {
        std::thread::sleep(std::time::Duration::from_millis(ms));
    }
}

#[cfg(not(debug_assertions))]
#[inline(always)]
pub fn round_trip() {}

#[cfg(any(test, feature = "test-kit"))]
pub use counting::{counted, one_at_a_time, Counts};

pub fn read_dir(path: &Path) -> std::io::Result<std::fs::ReadDir> {
    note(path, Op::DirRead);
    std::fs::read_dir(path)
}

pub fn metadata(path: &Path) -> std::io::Result<std::fs::Metadata> {
    note(path, Op::Stat);
    std::fs::metadata(path)
}

/// Free on Windows, which hands it over with the directory read; a stat of
/// its own elsewhere.
pub fn entry_metadata(entry: &std::fs::DirEntry) -> std::io::Result<std::fs::Metadata> {
    if !cfg!(windows) {
        note(&entry.path(), Op::Stat);
    }
    entry.metadata()
}

pub fn read(path: &Path) -> std::io::Result<Vec<u8>> {
    note(path, Op::Open);
    std::fs::read(path)
}

/// A file's text and where it stands, in one open (the open hands over its
/// times on a network drive too); None past `max` bytes.
pub fn read_text_and_metadata(
    path: &Path,
    max: u64,
) -> std::io::Result<Option<(String, std::fs::Metadata)>> {
    use std::io::Read;
    note(path, Op::Open);
    let mut file = std::fs::File::open(path)?;
    let meta = file.metadata()?;
    if meta.len() > max {
        return Ok(None);
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.read_to_end(&mut bytes)?;
    let (text, _) = crate::text_encoding::decode_or_error(&bytes)?;
    Ok(Some((text, meta)))
}

#[cfg_attr(not(any(test, feature = "test-kit")), allow(dead_code))]
#[derive(Clone, Copy)]
enum Op {
    DirRead,
    Stat,
    Open,
}

#[cfg(not(any(test, feature = "test-kit")))]
#[inline(always)]
fn note(_path: &Path, _op: Op) {
    round_trip();
}

#[cfg(any(test, feature = "test-kit"))]
use counting::note;

#[cfg(any(test, feature = "test-kit"))]
mod counting {
    use super::Op;
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;

    /// The disk calls made under one folder.
    #[derive(Clone, Copy, Debug, Default, PartialEq)]
    pub struct Counts {
        pub dir_reads: usize,
        pub stats: usize,
        pub opens: usize,
    }

    /// Each counting test's folder: tests run side by side, each counting
    /// only the calls under its own.
    static SCOPES: Mutex<Vec<(PathBuf, Counts)>> = Mutex::new(Vec::new());

    pub(super) fn note(path: &Path, op: Op) {
        super::round_trip();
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
    pub fn one_at_a_time() -> std::sync::MutexGuard<'static, ()> {
        ALONE.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The calls `run` makes under `root`.
    pub fn counted(root: &Path, run: impl FnOnce()) -> Counts {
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
