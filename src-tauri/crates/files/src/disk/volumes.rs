//! The volumes (drives, shares) folders were read from, as measured when a
//! read worked: the folder each one's mount begins at and its device. When
//! a folder can't be read any more, its volume's record says why in terms a
//! person can act on - the drive went away, or only the folder did - by
//! looking at that mount again, not by guessing from the path where a
//! system mounts its drives.

use crate::locks::locked;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Why a folder the tree had open can't be read. Shape shared with
/// `src/panels/files/tree-listings.ts` (through the generated bindings).
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Unreadable {
    /// The drive `drive` (a share's name, a drive letter) is no longer
    /// connected.
    DriveGone { drive: String },
    /// The read didn't come back: a drive that stopped answering.
    NotResponding,
    /// The drive is there; the folder isn't.
    FolderGone,
}

/// Each volume seen, by the folder its mount begins at: its device then.
static MOUNTS: Mutex<Vec<(PathBuf, u64)>> = Mutex::new(Vec::new());

/// A folder was read: the volume it is on is remembered, measured once.
pub fn read_from(dir: &Path) {
    let Some(dev) = device(dir) else { return };
    if locked(&MOUNTS)
        .iter()
        .any(|(root, d)| *d == dev && dir.starts_with(root))
    {
        return;
    }
    let root = mount_of(dir, dev);
    let mut mounts = locked(&MOUNTS);
    mounts.retain(|(r, _)| r != &root);
    mounts.push((root, dev));
}

/// Why `path` couldn't be read; None for anything else (permissions),
/// which its error says itself.
pub fn why_unreadable(path: &Path) -> Option<Unreadable> {
    if std::fs::symlink_metadata(path).is_ok() {
        return None;
    }
    // The nearest volume it was read from, below the system's own root.
    let known = locked(&MOUNTS)
        .iter()
        .filter(|(root, _)| root.parent().is_some() && path.starts_with(root))
        .max_by_key(|(root, _)| root.components().count())
        .cloned();
    let Some((root, dev)) = known else {
        return Some(Unreadable::FolderGone);
    };
    if device(&root) == Some(dev) {
        return Some(Unreadable::FolderGone);
    }
    let drive = root
        .file_name()
        .map_or_else(|| root.to_string_lossy(), |n| n.to_string_lossy())
        .into_owned();
    Some(Unreadable::DriveGone { drive })
}

/// The device `path` is on.
#[cfg(unix)]
fn device(path: &Path) -> Option<u64> {
    use std::os::unix::fs::MetadataExt;
    std::fs::metadata(path).ok().map(|m| m.dev())
}

/// Windows names a volume by its drive letter or share, which its paths
/// start with: there while that root is.
#[cfg(not(unix))]
fn device(path: &Path) -> Option<u64> {
    use std::hash::{Hash, Hasher};
    let root = path.ancestors().last()?;
    std::fs::metadata(path).ok()?;
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    root.hash(&mut hasher);
    Some(hasher.finish())
}

/// Where the mount of the volume `path` is on begins (a Trash of its own
/// goes there).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn mount_root(path: &Path) -> Option<PathBuf> {
    Some(mount_of(path, device(path)?))
}

/// Where the mount of `dir`, on device `dev`, begins: the topmost folder
/// above it on the same device.
fn mount_of(dir: &Path, dev: u64) -> PathBuf {
    let mut root = dir.to_path_buf();
    for above in dir.ancestors().skip(1) {
        if device(above) != Some(dev) {
            break;
        }
        root = above.to_path_buf();
    }
    root
}

/// Record `root` as a volume on `dev`, as `read_from` would: for tests,
/// which can't mount a drive.
#[cfg(any(test, feature = "test-kit"))]
pub fn note_mount(root: &Path, dev: u64) {
    locked(&MOUNTS).push((root.to_path_buf(), dev));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_gone_from_a_drive_still_there_is_said_gone() {
        let dir = tempfile::tempdir().unwrap();
        read_from(dir.path());
        let gone = dir.path().join("moved-away");
        assert_eq!(why_unreadable(&gone), Some(Unreadable::FolderGone));
        assert_eq!(why_unreadable(dir.path()), None);
    }

    /// A fake volume: a folder recorded as a mount, then unmounted (taken
    /// away), or replaced by an empty folder on another device, as an
    /// unmounted share's mount point is.
    #[test]
    fn a_drive_unmounted_is_said_gone_by_its_name() {
        let dir = tempfile::tempdir().unwrap();
        let share = dir.path().join("TextusFakeShare");
        std::fs::create_dir(&share).unwrap();
        // Its own device while mounted: anything but the folder's now.
        let mounted = device(&share).unwrap().wrapping_add(1);
        note_mount(&share, mounted);
        let folder = share.join("Exams/Exam2");
        assert_eq!(
            why_unreadable(&folder),
            Some(Unreadable::DriveGone {
                drive: "TextusFakeShare".into()
            })
        );
        // Gone altogether, mount point and all: the same.
        std::fs::remove_dir(&share).unwrap();
        assert_eq!(
            why_unreadable(&folder),
            Some(Unreadable::DriveGone {
                drive: "TextusFakeShare".into()
            })
        );
    }

    #[test]
    fn a_volume_is_measured_once_up_to_where_its_mount_begins() {
        let dir = tempfile::tempdir().unwrap();
        let deep = dir.path().join("a/b");
        std::fs::create_dir_all(&deep).unwrap();
        read_from(&deep);
        let dev = device(&deep).unwrap();
        let mounts = locked(&MOUNTS);
        let (root, _) = mounts
            .iter()
            .find(|(r, d)| *d == dev && deep.starts_with(r))
            .unwrap();
        assert!(dir.path().starts_with(root), "{root:?}");
    }
}
