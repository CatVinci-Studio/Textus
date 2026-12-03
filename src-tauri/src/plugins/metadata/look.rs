//! Looking at the index's files on disk, many at once: on a network drive
//! each look is a round trip, and one after another they add up to minutes.

use super::{modified_of, parse_document, DocumentMeta};
use crate::plugins::workspace::MAX_DOCUMENT_BYTES;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

/// Files looked at at once: enough to hide a network drive's round trips,
/// few enough not to flood it.
const AT_ONCE: usize = 32;

/// One file to look at, and where it stood when last read (None: never read).
pub(super) struct ToLook {
    pub(super) path: PathBuf,
    pub(super) key: String,
    pub(super) rel: String,
    pub(super) seen: Option<(Option<u128>, u64)>,
}

pub(super) enum Found {
    /// As it was when last read.
    Same,
    /// Not there any more.
    Gone,
    /// There, but not read (too large, unreadable): left as it was.
    Unread,
    Read {
        modified: Option<u128>,
        size: u64,
        meta: Box<DocumentMeta>,
    },
}

fn look(file: &ToLook) -> Found {
    let gone = |e: &std::io::Error| e.kind() == std::io::ErrorKind::NotFound;
    if let Some((modified, size)) = file.seen {
        match crate::walk::io::metadata(&file.path) {
            Err(e) if gone(&e) => return Found::Gone,
            Err(_) => return Found::Unread,
            Ok(stat) if modified_of(&stat) == modified && stat.len() == size => return Found::Same,
            Ok(_) => {}
        }
    }
    match crate::walk::io::read_text_and_metadata(&file.path, MAX_DOCUMENT_BYTES) {
        Err(e) if gone(&e) => Found::Gone,
        Err(_) | Ok(None) => Found::Unread,
        Ok(Some((text, stat))) => {
            let modified = modified_of(&stat);
            let mut meta = parse_document(&file.key, &file.rel, &text);
            meta.modified_ms = modified.map(|m| m as f64);
            Found::Read {
                modified,
                size: stat.len(),
                meta: Box::new(meta),
            }
        }
    }
}

/// What each file is now, by its place in `files`, AT_ONCE looked at
/// together.
pub(super) fn look_at(files: &[ToLook]) -> Vec<(usize, Found)> {
    let next = AtomicUsize::new(0);
    let workers = AT_ONCE.min(files.len());
    let mut found: Vec<(usize, Found)> = std::thread::scope(|scope| {
        let handles: Vec<_> = (0..workers)
            .map(|_| {
                scope.spawn(|| {
                    let mut mine = Vec::new();
                    loop {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        let Some(file) = files.get(i) else { break };
                        mine.push((i, look(file)));
                    }
                    mine
                })
            })
            .collect();
        handles
            .into_iter()
            .flat_map(|h| h.join().unwrap_or_default())
            .collect()
    });
    found.sort_unstable_by_key(|(i, _)| *i);
    found
}
