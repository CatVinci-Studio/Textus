//! Write-then-rename helpers so a crash mid-write can't leave a half-written
//! file. The temp file sits beside its target so the rename is atomic, and
//! the file (and on Unix the directory) is synced so the rename survives power loss.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

static COUNTER: AtomicU32 = AtomicU32::new(0);

/// Whether `path` is the temp file a write renames into place (`tmp_path`).
#[cfg(desktop)]
pub(crate) fn is_temp_name(path: &Path) -> bool {
    path.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|n| n.starts_with('.') && n.ends_with(".tmp"))
}

/// Where `path` really is, links followed; for one not there yet, its
/// folder's real path with its name.
pub(crate) fn real_path(path: &Path) -> Option<PathBuf> {
    std::fs::canonicalize(path).ok().or_else(|| {
        let dir = std::fs::canonicalize(path.parent()?).ok()?;
        Some(dir.join(path.file_name()?))
    })
}

/// Bytes of the target's name kept in its temp file's: the stamp, counter
/// and dots add up to ~36 more, and a name may be at most 255 (bytes on
/// ext4, characters on APFS, UTF-16 units on NTFS - none more than bytes).
const TMP_NAME_KEEP: usize = 200;

fn tmp_path(target: &Path) -> PathBuf {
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

/// `by`: the label of the window whose save it is, when one asked for it.
fn write_via_temp(
    target: &Path,
    contents: &[u8],
    secret: bool,
    by: Option<&str>,
) -> std::io::Result<()> {
    // Secrets always get a fresh owner-only file; anything else keeps what
    // the file it replaces had.
    let (real, permissions) = if secret {
        (target.to_path_buf(), None)
    } else {
        existing_target(target)?
    };
    let target = real.as_path();
    let tmp = tmp_path(target);
    // A file replaced (a save) is not news to the saving window's tree; a
    // new one is, and so is a save to the other windows' trees.
    #[cfg(desktop)]
    if permissions.is_some() {
        crate::commands::fs::watch::note_own_write(target, by);
    }
    #[cfg(not(desktop))]
    let _ = by;
    let result = (|| {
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
        file.write_all(contents)?;
        if let Some(permissions) = permissions {
            file.set_permissions(permissions)?;
        }
        file.sync_all()?;
        drop(file);
        std::fs::rename(&tmp, target)
    })();
    match result {
        Ok(()) => {
            sync_parent_dir(target);
            Ok(())
        }
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// Sync version, for the handful of call sites that aren't already async.
pub fn write_sync(target: &Path, contents: impl AsRef<[u8]>) -> std::io::Result<()> {
    write_via_temp(target, contents.as_ref(), false, None)
}

/// For credentials and API keys: the temp file is created owner-only (0600)
/// from the start, so the secret is never world-readable.
pub fn write_secret_sync(target: &Path, contents: impl AsRef<[u8]>) -> std::io::Result<()> {
    write_via_temp(target, contents.as_ref(), true, None)
}

/// Async version, on the blocking pool: fsync can take tens of milliseconds
/// on macOS and mustn't stall the runtime.
pub async fn write(target: &Path, contents: impl AsRef<[u8]>) -> std::io::Result<()> {
    write_by(target, contents, None).await
}

/// `write`, for the window labelled `by` when a window asked for it: the
/// other windows' trees still hear of it.
pub async fn write_by(
    target: &Path,
    contents: impl AsRef<[u8]>,
    by: Option<String>,
) -> std::io::Result<()> {
    let target = target.to_path_buf();
    let contents = contents.as_ref().to_vec();
    tokio::task::spawn_blocking(move || write_via_temp(&target, &contents, false, by.as_deref()))
        .await
        .map_err(std::io::Error::other)?
}

/// Creates `<temp dir>/<prefix><random><suffix>` with `create`, which must
/// fail with AlreadyExists; a taken name is retried.
fn create_unique<T>(
    prefix: &str,
    suffix: &str,
    create: impl Fn(&Path) -> std::io::Result<T>,
) -> std::io::Result<(PathBuf, T)> {
    use std::hash::{BuildHasher, Hasher};
    let dir = std::env::temp_dir();
    let mut attempts = 0;
    loop {
        // RandomState is seeded from the OS's randomness: enough to make
        // the name unguessable without a dependency for it.
        let mut hasher = std::collections::hash_map::RandomState::new().build_hasher();
        hasher.write_u32(std::process::id());
        hasher.write_u32(COUNTER.fetch_add(1, Ordering::Relaxed));
        let path = dir.join(format!("{prefix}{:016x}{suffix}", hasher.finish()));
        match create(&path) {
            Ok(made) => return Ok((path, made)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && attempts < 16 => {
                attempts += 1;
            }
            Err(e) => return Err(e),
        }
    }
}

/// A new file only its owner can read or write. Created exclusively: an
/// existing file is an error, and so is a symlink, which isn't followed.
fn create_private_file(path: &Path) -> std::io::Result<std::fs::File> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}

/// A new folder only its owner can enter. Like the file, an existing folder
/// or symlink of that name is an error rather than reused.
pub(crate) fn create_private_dir(path: &Path) -> std::io::Result<()> {
    let builder = std::fs::DirBuilder::new();
    #[cfg(unix)]
    let builder = {
        use std::os::unix::fs::DirBuilderExt;
        let mut builder = builder;
        builder.mode(0o700);
        builder
    };
    builder.create(path)
}

/// A scratch file in the system temp directory, removed on drop. On a shared
/// /tmp a guessable name could be planted by another user (the CLI installer
/// copies it as root), so the name is random and the file exclusive and owner-only.
#[cfg_attr(mobile, allow(dead_code))]
pub struct TempFile {
    path: PathBuf,
}

#[cfg_attr(mobile, allow(dead_code))]
impl TempFile {
    /// Creates `<temp dir>/<prefix><random><suffix>` holding `contents`.
    pub fn create(prefix: &str, suffix: &str, contents: impl AsRef<[u8]>) -> std::io::Result<Self> {
        let (path, mut file) = create_unique(prefix, suffix, create_private_file)?;
        // Owned from here, so a failed write still cleans up.
        let temp = TempFile { path };
        file.write_all(contents.as_ref())?;
        Ok(temp)
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

/// A scratch folder for a file that must keep its own name (PicGo uploads it
/// under that name). Made with [`TempFile`]'s care; dropping it removes its files and itself.
pub struct TempDir {
    path: PathBuf,
    files: Vec<PathBuf>,
}

impl TempDir {
    /// Creates `<temp dir>/<prefix><random>`, empty.
    pub fn create(prefix: &str) -> std::io::Result<Self> {
        let (path, ()) = create_unique(prefix, "", create_private_dir)?;
        Ok(TempDir {
            path,
            files: Vec::new(),
        })
    }

    /// Writes `contents` to a new file `name` in the folder; returns its path.
    pub fn write_file(
        &mut self,
        name: &str,
        contents: impl AsRef<[u8]>,
    ) -> std::io::Result<PathBuf> {
        if Path::new(name).file_name() != Some(name.as_ref()) {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidInput,
                format!("{name} is not a file name"),
            ));
        }
        let path = self.path.join(name);
        let mut file = create_private_file(&path)?;
        self.files.push(path.clone());
        file.write_all(contents.as_ref())?;
        Ok(path)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        // Only what this made is removed: its own files, then the folder,
        // which is left alone if anything else is in it.
        for file in &self.files {
            let _ = std::fs::remove_file(file);
        }
        let _ = std::fs::remove_dir(&self.path);
    }
}

#[cfg(test)]
mod tests;

/// `from` (a file or a folder) moved to `to`, its folder made first; to
/// another volume, copied as it is and the original removed once the copy is
/// whole. For the app's own data, or a file Textus AI made.
pub(crate) fn move_or_copy(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let Err(error) = std::fs::rename(from, to) else {
        return Ok(());
    };
    if error.kind() != std::io::ErrorKind::CrossesDevices || std::fs::symlink_metadata(to).is_ok() {
        return Err(error);
    }
    copy_whole(from, to)?;
    if std::fs::symlink_metadata(from)?.is_dir() {
        std::fs::remove_dir_all(from)
    } else {
        std::fs::remove_file(from)
    }
}

/// Whether `a` and `b` are one file (one name differing only in case on a
/// disk that doesn't tell case apart).
pub(crate) fn same_file(a: &std::path::Path, b: &std::path::Path) -> bool {
    let (Ok(a), Ok(b)) = (std::fs::symlink_metadata(a), std::fs::symlink_metadata(b)) else {
        // The other name isn't there at all: nothing to overwrite.
        return true;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        a.dev() == b.dev() && a.ino() == b.ino()
    }
    // Windows' disks don't tell case apart.
    #[cfg(not(unix))]
    {
        let _ = (a, b);
        true
    }
}

/// Whether moving `from` to `to` only respells its name: a change of case
/// on a disk that doesn't tell case apart, or (macOS) of Unicode form, as
/// `café` typed decomposed and composed - the name taken is its own.
pub(crate) fn respelled(from: &std::path::Path, to: &std::path::Path) -> bool {
    let lower = |p: &std::path::Path| p.to_string_lossy().to_lowercase();
    // Only where a file's identity can be read: elsewhere same_file says
    // yes to anything, and a rename would replace what is there.
    let other_form = cfg!(unix) && std::fs::symlink_metadata(to).is_ok();
    (lower(from) == lower(to) || other_form) && same_file(from, to)
}

/// A user's file or folder moved to `to`: renamed, or onto another disk
/// copied (links as links) with the original then put in the Trash. With no
/// Trash the copy is taken back and the original stays.
pub(crate) fn move_entry(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    let Err(error) = std::fs::rename(from, to) else {
        return Ok(());
    };
    // Something already at `to` is never copied over, nor taken back.
    if error.kind() != std::io::ErrorKind::CrossesDevices || std::fs::symlink_metadata(to).is_ok() {
        return Err(error);
    }
    copy_whole(from, to)?;
    let Err(why) = try_trash(from) else {
        return Ok(());
    };
    take_back(to);
    // Why the original couldn't go (a share with no Trash: `noTrash`), not
    // the rename's "Cross-device link", which says nothing to the user.
    Err(std::io::Error::other(why))
}

/// `from` copied to `to` as it is: a folder with all inside, a link as a link.
pub(crate) fn copy_entry(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    let kind = std::fs::symlink_metadata(from)?.file_type();
    if kind.is_symlink() {
        let target = std::fs::read_link(from)?;
        #[cfg(unix)]
        return std::os::unix::fs::symlink(target, to);
        #[cfg(windows)]
        return if from.is_dir() {
            std::os::windows::fs::symlink_dir(target, to)
        } else {
            std::os::windows::fs::symlink_file(target, to)
        };
    }
    if kind.is_dir() {
        std::fs::create_dir(to)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            copy_entry(&entry.path(), &to.join(entry.file_name()))?;
        }
        return Ok(());
    }
    std::fs::copy(from, to).map(|_| ())
}

/// `from` copied to `to`, or nothing left at `to` when the copy fails.
/// Something already at `to` is never copied over, nor taken back.
pub(crate) fn copy_whole(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    if std::fs::symlink_metadata(to).is_ok() {
        return Err(std::io::ErrorKind::AlreadyExists.into());
    }
    copy_entry(from, to).inspect_err(|_| take_back(to))
}

/// A copy made here, removed when the move can't finish.
fn take_back(copy: &std::path::Path) {
    let Ok(meta) = std::fs::symlink_metadata(copy) else {
        return;
    };
    let _ = if meta.is_dir() {
        std::fs::remove_dir_all(copy)
    } else {
        std::fs::remove_file(copy)
    };
}

/// `path` to the Trash, or why not: `noTrash` where there is none (and in
/// tests, whose files aren't the user's).
pub(crate) fn try_trash(path: &std::path::Path) -> Result<(), String> {
    #[cfg(all(desktop, not(test)))]
    return crate::commands::trash_place::trash_one(path).map(drop);
    #[cfg(any(not(desktop), test))]
    {
        let _ = path;
        Err(crate::errors::error("noTrash"))
    }
}

/// `path` (a file or a folder) out of the way the user can get it back:
/// to the Trash where the system has one, else removed - for what may hold
/// the user's own work (a plugin's notes, a skill they edited, a theme).
pub(crate) fn to_trash(path: &std::path::Path) -> Result<(), String> {
    if !path.exists() {
        return Ok(());
    }
    // Tests' own temporary files aren't sent to the user's Trash.
    #[cfg(all(desktop, not(test)))]
    return trash::delete(path).map_err(|e| e.to_string());
    #[cfg(any(not(desktop), test))]
    {
        if path.is_dir() {
            std::fs::remove_dir_all(path)
        } else {
            std::fs::remove_file(path)
        }
        .map_err(|e| e.to_string())
    }
}

/// Refuses to trash the folder `shown` (the tree's root, a plugin's
/// folder) or any folder holding it.
pub(crate) fn may_trash(
    path: &std::path::Path,
    shown: Option<&std::path::Path>,
) -> Result<(), String> {
    if let Some(root) = shown.and_then(|r| std::fs::canonicalize(r).ok()) {
        if root.starts_with(path) {
            return Err(crate::errors::error("trashShownFolder"));
        }
    }
    Ok(())
}

/// A file of the user's to the Trash, never deleted, as [`may_trash`]
/// allows. Where the system has no Trash it is refused with `noTrash`;
/// iOS's is reached through the native plugin instead.
pub(crate) fn user_file_to_trash(
    path: &std::path::Path,
    shown: Option<&std::path::Path>,
) -> Result<(), String> {
    may_trash(path, shown)?;
    // The tree's way, so a drive with no Trash says `noTrash` here too.
    #[cfg(desktop)]
    return crate::commands::trash_place::trash_one(path).map(drop);
    #[cfg(not(desktop))]
    Err(crate::errors::error("noTrash"))
}
