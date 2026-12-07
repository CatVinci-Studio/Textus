//! The vault's files, walked once and kept until the disk hub says an
//! entry under it came or went (`forget_under`), or the window came back
//! from another app (`forget_all`): resolving a note's links and embeds
//! looks each up in this list rather than on disk.

use super::{index_vault_within, VaultIndex, VAULT_LIMITS};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

pub(super) struct CachedIndex {
    pub(super) root: PathBuf,
    pub(super) files: Arc<VaultIndex>,
    /// The walk stopped at a limit: a file not in `files` may still exist.
    pub(super) cut: bool,
}

/// The vaults indexed lately, most recently used first.
const MAX_CACHED_VAULTS: usize = 4;

static INDEXES: Mutex<Vec<CachedIndex>> = Mutex::new(Vec::new());
/// Held while a vault is walked: the lookups of a note's many embeds wait
/// for that one walk rather than each walking it at once.
static WALKING: Mutex<Vec<(PathBuf, Arc<Mutex<()>>)>> = Mutex::new(Vec::new());

fn walking(root: &Path) -> Arc<Mutex<()>> {
    let mut all = WALKING.lock().unwrap_or_else(|e| e.into_inner());
    all.retain(|(_, gate)| Arc::strong_count(gate) > 1);
    match all.iter().find(|(r, _)| r == root) {
        Some((_, gate)) => gate.clone(),
        None => {
            let gate = Arc::new(Mutex::new(()));
            all.push((root.to_path_buf(), gate.clone()));
            gate
        }
    }
}

/// Moves `root`'s index to the front of `cache` (or puts `fresh` there) and
/// drops what falls past MAX_CACHED_VAULTS.
pub(super) fn touch_cached(cache: &mut Vec<CachedIndex>, root: &Path, fresh: Option<CachedIndex>) {
    let found = cache.iter().position(|c| c.root == root);
    let entry = match (fresh, found) {
        (Some(entry), found) => {
            if let Some(i) = found {
                cache.remove(i);
            }
            entry
        }
        (None, Some(i)) => cache.remove(i),
        (None, None) => return,
    };
    cache.insert(0, entry);
    cache.truncate(MAX_CACHED_VAULTS);
}

/// An entry came or went at `path`: the index of each vault holding it is
/// built again when next asked, unless the walk never goes there.
pub(crate) fn forget_under(path: &Path) {
    if let Ok(mut cache) = INDEXES.lock() {
        cache.retain(|c| {
            path.strip_prefix(&c.root)
                .map_or(true, crate::walk::outside_every_walk)
        });
    }
}

/// The index of each vault not inside one of `reported` (folders whose
/// changes the system reports whole) built again when next asked.
pub(crate) fn forget_outside(reported: &[PathBuf]) {
    if let Ok(mut cache) = INDEXES.lock() {
        cache.retain(|c| reported.iter().any(|r| c.root.starts_with(r)));
    }
}

/// Every vault's index built again when next asked.
pub(crate) fn forget_all() {
    if let Ok(mut cache) = INDEXES.lock() {
        cache.clear();
    }
}

/// The vault's index, as kept since it was last walked.
pub(crate) fn cached_index(root: &Path) -> Arc<VaultIndex> {
    crate::disk::tell_caches();
    let hit = || {
        let mut cache = INDEXES.lock().ok()?;
        let files = cache
            .iter()
            .find(|c| c.root == root)
            .map(|c| c.files.clone())?;
        touch_cached(&mut cache, root, None);
        Some(files)
    };
    if let Some(files) = hit() {
        return files;
    }
    let gate = walking(root);
    let _walk = gate.lock().unwrap_or_else(|e| e.into_inner());
    // Walked by another lookup while this one waited.
    if let Some(files) = hit() {
        return files;
    }
    let (found, cut) = index_vault_within(root, VAULT_LIMITS.files, VAULT_LIMITS.entries);
    let files = Arc::new(VaultIndex::from(found));
    if let Ok(mut cache) = INDEXES.lock() {
        let entry = CachedIndex {
            root: root.to_path_buf(),
            files: files.clone(),
            cut,
        };
        touch_cached(&mut cache, root, Some(entry));
    }
    files
}

/// Whether `root`'s index, as last built, stopped before the vault's end.
pub(super) fn index_cut(root: &Path) -> bool {
    INDEXES
        .lock()
        .is_ok_and(|cache| cache.iter().any(|c| c.root == root && c.cut))
}
