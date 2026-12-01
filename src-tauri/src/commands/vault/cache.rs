//! The vault's files, walked once and kept a while: resolving a note's links
//! and embeds looks each up in this list rather than on disk.

use super::{index_vault_within, VaultIndex, MAX_INDEXED_FILES, MAX_VISITED_ENTRIES};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// How long an index is trusted. A miss rebuilds it sooner (MISS_REBUILD_AFTER),
/// so a just-saved image shows.
const INDEX_TTL: Duration = Duration::from_secs(60);
const MISS_REBUILD_AFTER: Duration = Duration::from_secs(2);
/// On a network drive, where the walk is a round trip per folder: a broken
/// link in a note shown must not walk the share every two seconds.
const MISS_REBUILD_AFTER_NETWORK: Duration = Duration::from_secs(30);

pub(super) struct CachedIndex {
    pub(super) root: PathBuf,
    pub(super) built: Instant,
    pub(super) files: Arc<VaultIndex>,
    /// The walk stopped at a limit: a file not in `files` may still exist.
    pub(super) cut: bool,
    pub(super) network: bool,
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

/// The vault's index, built again when it is older than INDEX_TTL - or, for
/// a lookup that just missed (`fresh`), older than MISS_REBUILD_AFTER.
pub(crate) fn cached_index(root: &Path, fresh: bool) -> Arc<VaultIndex> {
    let hit = || {
        let mut cache = INDEXES.lock().ok()?;
        let files = cache
            .iter()
            .find(|c| {
                let limit = match (fresh, c.network) {
                    (false, _) => INDEX_TTL,
                    (true, false) => MISS_REBUILD_AFTER,
                    (true, true) => MISS_REBUILD_AFTER_NETWORK,
                };
                c.root == root && c.built.elapsed() < limit
            })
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
    let (found, cut) = index_vault_within(root, MAX_INDEXED_FILES, MAX_VISITED_ENTRIES);
    let files = Arc::new(VaultIndex::from(found));
    if let Ok(mut cache) = INDEXES.lock() {
        let entry = CachedIndex {
            root: root.to_path_buf(),
            built: Instant::now(),
            files: files.clone(),
            cut,
            network: crate::network_fs::is_network(root),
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
