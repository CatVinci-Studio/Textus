//! Why a folder the tree had open can't be read any more, in the terms a
//! person can act on: the network drive it is on went away, the drive is
//! there but doesn't answer, or the folder itself is gone (moved, renamed,
//! deleted). A share that drops takes its mount with it, so "not found" alone
//! can't tell the first from the last.

use serde::Serialize;
use std::path::Path;
#[cfg(any(target_os = "macos", target_os = "linux", windows))]
use std::path::{Component, PathBuf};

/// Shape shared with `src/files/tree-listings.ts` (through the generated
/// bindings).
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Unreadable {
    /// The drive `drive` (a share's name, a drive letter) is no longer
    /// connected.
    DriveGone { drive: String },
    /// The read didn't come back in time: a drive that stopped answering.
    NotResponding,
    /// The drive is there; the folder isn't.
    FolderGone,
}

/// Why `path` couldn't be read, `timed_out` when the read was given up on;
/// None for anything else (permissions), said by the error itself.
pub(crate) fn why_unreadable(path: &Path, timed_out: bool) -> Option<Unreadable> {
    if timed_out {
        // Not asked again: a drive that doesn't answer would hold this too.
        return Some(Unreadable::NotResponding);
    }
    if std::fs::symlink_metadata(path).is_ok() {
        return None;
    }
    Some(match drive_gone(path) {
        Some(drive) => Unreadable::DriveGone { drive },
        None => Unreadable::FolderGone,
    })
}

/// Whether `a` is a mount point: on another device than its parent.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn mounted_at(a: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let (Ok(here), Some(Ok(above))) = (std::fs::metadata(a), a.parent().map(std::fs::metadata))
    else {
        return false;
    };
    here.dev() != above.dev()
}

/// The first `depth` components of `path` below its root, as a path.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn head(path: &Path, depth: usize) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    let mut names = 0;
    for part in path.components() {
        out.push(part);
        if let Component::Normal(_) = part {
            names += 1;
            if names == depth {
                return Some(out);
            }
        }
    }
    None
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn name_of(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// macOS mounts every other drive at `/Volumes/<name>` and takes the folder
/// away when it goes (or leaves it, unmounted, for a moment).
#[cfg(target_os = "macos")]
fn drive_gone(path: &Path) -> Option<String> {
    let mount = head(path, 2).filter(|m| m.starts_with("/Volumes"))?;
    (!mounted_at(&mount)).then(|| name_of(&mount))
}

/// Linux mounts drives below /mnt, /media/<user>, /run/media/<user> and
/// gvfs' /run/user/<uid>/gvfs/<share>: gone, the mount point is left empty
/// or not there at all.
#[cfg(target_os = "linux")]
fn drive_gone(path: &Path) -> Option<String> {
    const PLACES: &[(&str, usize)] = &[
        ("/mnt", 2),
        ("/media", 3),
        ("/run/media", 4),
        ("/run/user", 5),
    ];
    let (_, depth) = PLACES.iter().find(|(top, _)| path.starts_with(top))?;
    let mount = head(path, *depth)?;
    (!mounted_at(&mount)).then(|| name_of(&mount))
}

/// A drive letter with no drive behind it any more (a mapped share
/// disconnected), or a `\\server\share` that can't be reached.
#[cfg(windows)]
fn drive_gone(path: &Path) -> Option<String> {
    use std::path::Prefix;
    let Some(Component::Prefix(prefix)) = path.components().next() else {
        return None;
    };
    let (name, root) = match prefix.kind() {
        Prefix::Disk(l) | Prefix::VerbatimDisk(l) => {
            let l = l as char;
            (format!("{l}:"), PathBuf::from(format!("{l}:\\")))
        }
        Prefix::UNC(server, share) | Prefix::VerbatimUNC(server, share) => {
            let (server, share) = (server.to_string_lossy(), share.to_string_lossy());
            (
                format!(r"\\{server}\{share}"),
                PathBuf::from(format!(r"\\{server}\{share}\")),
            )
        }
        _ => return None,
    };
    (!root.exists()).then_some(name)
}

#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
fn drive_gone(_path: &Path) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_gone_from_a_drive_still_there_is_said_gone() {
        let dir = tempfile::tempdir().unwrap();
        let gone = dir.path().join("moved-away");
        assert_eq!(why_unreadable(&gone, false), Some(Unreadable::FolderGone));
        assert_eq!(why_unreadable(dir.path(), false), None);
    }

    #[test]
    fn a_read_given_up_on_is_a_drive_not_answering() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            why_unreadable(dir.path(), true),
            Some(Unreadable::NotResponding)
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_share_unmounted_is_said_gone_by_its_name() {
        let path = Path::new("/Volumes/TextusNoSuchShare/Exams/Exam2");
        assert_eq!(
            why_unreadable(path, false),
            Some(Unreadable::DriveGone {
                drive: "TextusNoSuchShare".into()
            })
        );
        // The startup disk is no other drive: a folder gone from it is gone.
        assert_eq!(
            why_unreadable(Path::new("/Users/Shared/textus-no-such-folder"), false),
            Some(Unreadable::FolderGone)
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn the_head_of_a_path_counts_names_only() {
        assert_eq!(
            head(Path::new("/Volumes/Share/a/b"), 2),
            Some(PathBuf::from("/Volumes/Share"))
        );
        assert_eq!(head(Path::new("/Volumes"), 2), None);
    }
}
