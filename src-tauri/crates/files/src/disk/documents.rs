//! Reading a document with its version, and writing one only over the
//! version its tab holds (compare and swap): the one place a save decides
//! whether the file is still the one the user was editing.
//!
//! The new text is written beside the file first (the slow part: the bytes
//! and their fsync); the version is compared right before the rename, so
//! another app's write can slip in only between that look and the rename.
//! No file system offers more (SMB, iCloud, NTFS have no rename-if). Within
//! the app, writes and moves of one path take turns ([`hold`]).

use super::moves;
use super::version::{DiskState, Version};
use crate::locks::locked;
use crate::text_encoding::{decode_or_error, encode, TextEncoding};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

/// A document as read: its text, the version it was read at and the
/// encoding its bytes were in, written back in it. Shape shared with
/// `DocumentRead` in `src/platform/bindings/files.ts`.
#[derive(Clone, Debug, serde::Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct DocumentRead {
    pub text: String,
    pub version: Version,
    pub encoding: TextEncoding,
}

/// What a guarded write came to. Shape shared with `Written` in
/// `src/platform/bindings/files.ts`.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Written {
    /// Written at `path` - where the app moved the file meanwhile, if it
    /// did - in `encoding`, which is now at `version`.
    Saved {
        path: String,
        version: Version,
        encoding: TextEncoding,
    },
    /// Someone else changed the file since: it is at `version`, unwritten.
    Changed { version: Version },
    /// The file is gone (deleted, or moved by another app), unwritten.
    Gone,
}

/// Turns for writes and moves, by path: a fixed set, so two paths may now
/// and then share one, which only makes them take turns.
static TURNS: [Mutex<()>; 32] = [const { Mutex::new(()) }; 32];

fn turn_of(path: &Path) -> usize {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    path.hash(&mut hasher);
    (hasher.finish() % TURNS.len() as u64) as usize
}

/// Waits for the turn of each of `paths`, in one order so two callers
/// can't each hold what the other waits for.
pub fn hold(paths: &[&Path]) -> Vec<MutexGuard<'static, ()>> {
    let mut turns: Vec<usize> = paths.iter().map(|p| turn_of(p)).collect();
    turns.sort_unstable();
    turns.dedup();
    turns.into_iter().map(|i| locked(&TURNS[i])).collect()
}

/// `path`'s text and its version, both of the one file read: a save
/// renaming a new file over it meanwhile leaves this read whole and old.
pub fn read_now(path: &Path) -> std::io::Result<DocumentRead> {
    let mut file = std::fs::File::open(path)?;
    let version = Version::of(&file)?;
    let mut bytes = Vec::new();
    std::io::Read::read_to_end(&mut file, &mut bytes)?;
    let (text, encoding) = decode_or_error(&bytes)?;
    Ok(DocumentRead {
        text,
        version,
        encoding,
    })
}

/// Where a write expecting `expected` goes: `path` while it is still at
/// that version (or, expecting none, whatever is there); where the app
/// moved it, while that file is; else why not. A file that can't be looked
/// at is an error: never taken for gone and written anew.
fn place_for(path: &Path, expected: Option<&Version>) -> std::io::Result<Result<PathBuf, Written>> {
    let Some(expected) = expected else {
        return Ok(Ok(path.to_path_buf()));
    };
    Ok(match DiskState::of(path) {
        DiskState::Present { version } if &version == expected => Ok(path.to_path_buf()),
        DiskState::Present { version } => Err(Written::Changed { version }),
        here => match moves::follow(path) {
            Some(to) if DiskState::of(&to).version() == Some(expected) => Ok(to),
            _ => match here {
                DiskState::Unavailable { error } => return Err(std::io::Error::other(error)),
                _ => Err(Written::Gone),
            },
        },
    })
}

/// `text` written at `path` in `encoding` if it is still at `expected`
/// (None: whatever is there, or nothing - Save As, a draft's first file,
/// the user's Overwrite). An error is a write that failed (read-only, the
/// drive gone), never a conflict.
pub fn write_now(
    path: &Path,
    text: &str,
    encoding: TextEncoding,
    expected: Option<&Version>,
) -> std::io::Result<Written> {
    write_with(path, text, encoding, expected, || {})
}

/// `write_now`, `meanwhile` run once the new text is written beside the
/// file and before it is compared: where tests put another app's write.
fn write_with(
    path: &Path,
    text: &str,
    encoding: TextEncoding,
    expected: Option<&Version>,
    meanwhile: impl FnOnce(),
) -> std::io::Result<Written> {
    // Text its encoding can't hold is refused before anything is staged.
    let bytes = encode(text, encoding)?;
    let _turn = hold(&[path]);
    let place = match place_for(path, expected)? {
        Ok(place) => place,
        Err(not) => return Ok(not),
    };
    if let Some(parent) = place.parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent)?;
    }
    let staged = crate::atomic::stage(
        &place,
        |file| file.write_all(&bytes),
        crate::atomic::Over::Kept,
    )?;
    meanwhile();
    // Looked at again right before the rename: someone may have written
    // while the new text was being written and synced.
    if let Some(expected) = expected {
        match DiskState::of(staged.target()) {
            DiskState::Present { version } if &version != expected => {
                return Ok(Written::Changed { version });
            }
            DiskState::Gone => return Ok(Written::Gone),
            _ => {}
        }
    }
    let target = staged.target().to_path_buf();
    staged.commit()?;
    let version = match DiskState::of(&target) {
        DiskState::Present { version } => version,
        DiskState::Gone => return Err(std::io::ErrorKind::NotFound.into()),
        DiskState::Unavailable { error } => return Err(std::io::Error::other(error)),
    };
    Ok(Written::Saved {
        path: place.to_string_lossy().into_owned(),
        version,
        encoding,
    })
}

/// A document's text and the version it was read at, for a window. Off
/// the async runtime: a read can wait on a slow share.
pub async fn read(path: String) -> Result<DocumentRead, String> {
    crate::fs::require_non_empty(&path)?;
    crate::own::not_a_secret(&path)?;
    blocking(move || read_now(Path::new(&path)).map_err(|e| e.to_string())).await
}

/// Where `path` stands now: its version, gone, or not to be looked at.
pub async fn state(path: String) -> Result<DiskState, String> {
    crate::fs::require_non_empty(&path)?;
    blocking(move || Ok(DiskState::of(Path::new(&path)))).await
}

/// `text` written at `path` in `encoding` (the one it was read in; None
/// is UTF-8) if the file there is still at `expected`; None writes
/// whatever is there (a new file, the user's Overwrite).
pub async fn write(
    path: String,
    text: String,
    expected: Option<Version>,
    encoding: Option<TextEncoding>,
) -> Result<Written, String> {
    crate::fs::require_non_empty(&path)?;
    crate::own::not_a_secret(&path)?;
    let path = PathBuf::from(path);
    blocking(move || {
        write_now(
            &path,
            &text,
            encoding.unwrap_or_default(),
            expected.as_ref(),
        )
        .map_err(|e| e.to_string())
    })
    .await
}

async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    crate::runtime::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
#[path = "documents_tests.rs"]
mod tests;
