//! The write itself: new contents into a temp file beside the target,
//! synced, then renamed over it, keeping what the old file had
//! ([`super::keep_meta`]).

use super::{keep_meta, COUNTER};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

/// Bytes of the target's name kept in its temp file's: the stamp, counter
/// and dots add up to ~36 more, and a name may be at most 255 (bytes on
/// ext4, characters on APFS, UTF-16 units on NTFS - none more than bytes).
const TMP_NAME_KEEP: usize = 200;

pub(super) fn tmp_path(target: &Path) -> PathBuf {
    let name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file");
    // A name near the limit would leave no room for the temp file's own:
    // cut, on a character, so the save of a long name still goes through.
    let mut keep = name.len().min(TMP_NAME_KEEP);
    while !name.is_char_boundary(keep) {
        keep -= 1;
    }
    let name = &name[..keep];
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp_name = format!(".{name}.{stamp}-{seq}.tmp");
    target.with_file_name(tmp_name)
}

/// Makes a completed rename in `target`'s directory durable. Best effort:
/// some filesystems refuse to fsync a directory.
fn sync_parent_dir(target: &Path) {
    #[cfg(unix)]
    if let Some(dir) = target.parent() {
        let dir = if dir.as_os_str().is_empty() {
            Path::new(".")
        } else {
            dir
        };
        if let Ok(handle) = std::fs::File::open(dir) {
            let _ = handle.sync_all();
        }
    }
    // Windows has no directory handles to sync; NTFS journals the rename.
    #[cfg(not(unix))]
    let _ = target;
}

/// The real path to write (symlinks are written through) and the permissions
/// to keep. A read-only file is refused rather than replaced.
fn existing_target(target: &Path) -> std::io::Result<(PathBuf, Option<std::fs::Permissions>)> {
    let real = match std::fs::canonicalize(target) {
        Ok(real) => real,
        Err(_) => return Ok((target.to_path_buf(), None)),
    };
    let permissions = std::fs::metadata(&real)?.permissions();
    if permissions.readonly() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            format!("{} is read-only", real.display()),
        ));
    }
    Ok((real, Some(permissions)))
}

/// A file's new contents written whole beside it (`tmp`), not yet in its
/// place: [`Staged::commit`] renames it there, and dropped uncommitted it
/// is removed. The slow part of a save (the write and its fsync) happens
/// before anything is decided, so a save that compares the file's version
/// first (`crate::disk::documents`) does it right before the rename.
pub(crate) struct Staged {
    tmp: PathBuf,
    target: PathBuf,
    /// The path as the caller gave it.
    given: PathBuf,
    existed: bool,
    committed: bool,
}

impl Staged {
    /// The file it replaces, links followed.
    pub(crate) fn target(&self) -> &Path {
        &self.target
    }

    /// Puts the new contents in place; every window hears of it
    /// (`crate::disk::hub`).
    pub(crate) fn commit(mut self) -> std::io::Result<()> {
        keep_meta::replace(&self.tmp, &self.target, self.existed)?;
        self.committed = true;
        sync_parent_dir(&self.target);
        crate::disk::hub::announce_written(&self.given, !self.existed);
        Ok(())
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        if !self.committed {
            let _ = std::fs::remove_file(&self.tmp);
        }
    }
}

/// What a write puts its new file over.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Over {
    /// A file whose permissions, attributes and dates the new one keeps.
    Kept,
    /// A secret: a fresh owner-only file, nothing kept.
    Secret,
    /// An empty file this process just claimed (create_new) to hold the
    /// name: nothing to keep, so a plain rename puts the new one in place.
    /// Windows' ReplaceFileW would move the claim aside first, leaving the
    /// name free for a moment to another claim.
    Claimed,
}

/// `fill` writes the new contents into the temp file.
pub(crate) fn stage(
    target: &Path,
    fill: impl FnOnce(&mut std::fs::File) -> std::io::Result<()>,
    over: Over,
) -> std::io::Result<Staged> {
    let secret = over == Over::Secret;
    let (real, permissions) = match over {
        Over::Kept => existing_target(target)?,
        Over::Secret | Over::Claimed => (target.to_path_buf(), None),
    };
    let given = target.to_path_buf();
    let target = real.as_path();
    let tmp = tmp_path(target);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    if secret {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    #[cfg(not(unix))]
    let _ = secret;
    let mut file = options.open(&tmp)?;
    // Owned from here: a failure below takes the temp file away.
    let staged = Staged {
        tmp,
        target: target.to_path_buf(),
        given,
        existed: permissions.is_some(),
        committed: false,
    };
    fill(&mut file)?;
    if let Some(permissions) = permissions {
        file.set_permissions(permissions)?;
        keep_meta::carry_over(target, &file);
    }
    file.sync_all()?;
    Ok(staged)
}

pub(super) fn write_via_temp(
    target: &Path,
    fill: impl FnOnce(&mut std::fs::File) -> std::io::Result<()>,
    over: Over,
) -> std::io::Result<()> {
    stage(target, fill, over)?.commit()
}
