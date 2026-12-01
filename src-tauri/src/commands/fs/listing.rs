//! A folder's entries as the file tree shows them, one folder or several at
//! once: the tree asks for every folder it shows open together, so a tree
//! several levels deep costs one round trip to a slow drive, not one per level.

use serde::Serialize;
use std::path::Path;
use std::sync::LazyLock;
use std::time::Duration;
use tauri::ipc::Channel;

use super::require_non_empty;
use crate::slow_reads::SlowReads;

/// Shape shared with `src/platform/bindings/files.ts` (generated) and the
/// tree's store (`src/files/tree-listings.ts`).
#[derive(Serialize, Clone)]
#[cfg_attr(test, derive(specta::Type))]
pub struct DirEntryInfo {
    name: String,
    path: String,
    is_dir: bool,
    /// Last modified, in ms since the epoch, for the tree's sort by date;
    /// None where the system doesn't say.
    modified_ms: Option<f64>,
    /// Hidden: a name starting with a dot, or on Windows a file marked hidden or
    /// system (desktop.ini).
    hidden: bool,
    /// Left out by a `.gitignore` or as build output, as the file search
    /// leaves it out; the tree shows it dimmed.
    ignored: bool,
}

/// One folder's answer in a `list_dirs`: its entries, or why it couldn't be
/// read. Shape shared with `src/files/tree-listings.ts`.
#[derive(Serialize)]
#[cfg_attr(test, derive(specta::Type))]
pub struct DirListing {
    path: String,
    entries: Option<Vec<DirEntryInfo>>,
    error: Option<String>,
    /// With an error: why, when it is a drive gone, a drive not answering
    /// or the folder gone, for the tree to say so plainly.
    why: Option<super::unreadable::Unreadable>,
}

/// Whether Windows marks `meta` hidden or system; never elsewhere.
#[cfg(windows)]
fn marked_hidden(meta: &std::fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    meta.file_attributes() & (HIDDEN | SYSTEM) != 0
}

#[cfg(not(windows))]
fn marked_hidden(_meta: &std::fs::Metadata) -> bool {
    false
}

/// Lists the immediate children of a directory. One blocking read off the
/// async runtime, so a slow network mount doesn't stall the app.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn list_dir(path: String) -> Result<Vec<DirEntryInfo>, String> {
    require_non_empty(&path)?;
    list_soon(path, true).await
}

/// Lists each of `paths` at once, each answer sent to `on_listing` as it
/// comes: a slow folder holds back only itself. `times`: with each entry's
/// modification time, which costs a stat per entry outside Windows; the
/// tree asks for them only to sort by date. `recheck`: the ignore files of
/// the folders above looked at again (the tree reading every folder on
/// coming to the front), however lately they were.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn list_dirs(
    paths: Vec<String>,
    times: bool,
    recheck: bool,
    on_listing: Channel<DirListing>,
) -> Result<(), String> {
    if recheck {
        crate::walk::recheck_above();
    }
    let mut reads = tokio::task::JoinSet::new();
    for path in paths {
        reads.spawn(async move {
            let read = match require_non_empty(&path) {
                Ok(()) => list_soon(path.clone(), times).await,
                Err(e) => Err(e),
            };
            let (entries, error, why) = match read {
                Ok(entries) => (Some(entries), None, None),
                Err(error) => {
                    let timed_out = error == TIMED_OUT;
                    let at = path.clone();
                    // A look of its own at the drive, which may hang too.
                    let why = within(
                        WHY_TIMEOUT,
                        WHYS.read(at.clone(), move || {
                            Ok(super::unreadable::why_unreadable(Path::new(&at), timed_out))
                        }),
                    )
                    .await
                    .ok()
                    .flatten();
                    (None, Some(error), why)
                }
            };
            DirListing {
                path,
                entries,
                error,
                why,
            }
        });
    }
    while let Some(done) = reads.join_next().await {
        let listing = done.map_err(|e| e.to_string())?;
        on_listing.send(listing).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// How long a folder may take to list before the tree is told it timed out:
/// a share gone away (sleep, a VPN dropped) can hold a read for a minute or
/// more, and the tree should say so and offer to try again well before.
const LIST_TIMEOUT: Duration = Duration::from_secs(15);

/// How long finding out why a folder couldn't be read may take.
const WHY_TIMEOUT: Duration = Duration::from_secs(3);

/// The error of a listing given up on after `LIST_TIMEOUT`.
const TIMED_OUT: &str = "Listing the folder timed out";

/// Listings under way, by folder and whether with times: asked again while
/// one hangs, the tree waits on it rather than starting another.
static LISTINGS: LazyLock<SlowReads<(String, bool), Vec<DirEntryInfo>>> =
    LazyLock::new(SlowReads::default);

/// Looks at why a folder couldn't be read, under way by folder.
static WHYS: LazyLock<SlowReads<String, Option<super::unreadable::Unreadable>>> =
    LazyLock::new(SlowReads::default);

async fn list_soon(path: String, times: bool) -> Result<Vec<DirEntryInfo>, String> {
    let key = (path.clone(), times);
    within(
        LIST_TIMEOUT,
        LISTINGS.read(key, move || list_dir_now(Path::new(&path), times)),
    )
    .await
}

/// `read`'s answer, given up after `limit`; the read itself goes on
/// (SlowReads), as one stuck in the system can't be cancelled.
async fn within<T>(
    limit: Duration,
    read: impl std::future::Future<Output = Result<T, String>>,
) -> Result<T, String> {
    tokio::time::timeout(limit, read)
        .await
        .unwrap_or_else(|_| Err(TIMED_OUT.to_string()))
}

/// Whether the directory read already carries each entry's metadata
/// (Windows' FindNextFile does); elsewhere it is a stat per entry, a round
/// trip each on a network drive.
const METADATA_IS_FREE: bool = cfg!(windows);

/// Stats made at once when the times are asked for: a network drive answers
/// several in flight far sooner than one after another.
const STATS_AT_ONCE: usize = 16;

/// What a file manager leaves beside files, never shown by date: not worth a
/// stat each (`._name` is the AppleDouble a Mac writes to a share).
fn is_litter(name: &str) -> bool {
    name.starts_with("._") || name == ".DS_Store"
}

/// Each entry's metadata where it is wanted: none unless `times` (the
/// tree's sort by date) or free; the stats spread over a few threads.
fn metadata_of(
    entries: &[std::fs::DirEntry],
    names: &[String],
    times: bool,
) -> Vec<Option<std::fs::Metadata>> {
    let wanted = |i: usize| METADATA_IS_FREE || (times && !is_litter(&names[i]));
    let one = |i: usize| {
        wanted(i)
            .then(|| crate::walk::io::entry_metadata(&entries[i]).ok())
            .flatten()
    };
    let parallel = !METADATA_IS_FREE && times && entries.len() > STATS_AT_ONCE;
    if !parallel {
        return (0..entries.len()).map(one).collect();
    }
    let chunk = entries.len().div_ceil(STATS_AT_ONCE);
    let indices: Vec<usize> = (0..entries.len()).collect();
    std::thread::scope(|scope| {
        let parts: Vec<_> = indices
            .chunks(chunk)
            .map(|part| scope.spawn(|| part.iter().map(|&i| one(i)).collect::<Vec<_>>()))
            .collect();
        parts
            .into_iter()
            .flat_map(|part| part.join().unwrap_or_default())
            .collect()
    })
}

/// `dir`'s entries, from one read of it; with `times`, their modification
/// times too.
fn list_dir_now(dir: &Path, times: bool) -> Result<Vec<DirEntryInfo>, String> {
    let reader = crate::walk::io::read_dir(dir).map_err(|e| e.to_string())?;
    let mut entries = Vec::new();
    let mut names = Vec::new();
    let mut kinds = Vec::new();
    let mut found = crate::walk::Found::default();
    for entry in reader {
        let entry = entry.map_err(|e| e.to_string())?;
        let kind = entry.file_type().map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        found.note(&name, kind.is_file());
        names.push(name);
        kinds.push(kind.is_dir());
        entries.push(entry);
    }
    let metadata = metadata_of(&entries, &names, times);
    let ignored = crate::walk::ignored_in(dir, found);
    let mut items: Vec<DirEntryInfo> = entries
        .iter()
        .zip(names)
        .zip(kinds)
        .zip(metadata)
        .map(|(((entry, name), is_dir), meta)| {
            let path = entry.path();
            DirEntryInfo {
                hidden: name.starts_with('.') || meta.as_ref().is_some_and(marked_hidden),
                modified_ms: meta.as_ref().and_then(crate::walk::modified_ms),
                name,
                ignored: ignored(&path, is_dir),
                path: path.to_string_lossy().to_string(),
                is_dir,
            }
        })
        .collect();
    items.sort_by_cached_key(|item| (!item.is_dir, item.name.to_lowercase()));
    Ok(items)
}

#[cfg(test)]
mod tests;
