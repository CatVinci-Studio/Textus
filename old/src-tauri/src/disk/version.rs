//! A file's version: what changes whenever its contents may have, so a tab
//! holding one can tell "the file as I read or wrote it" from "someone
//! else's". The window never looks inside it; it only compares two.

use serde::{Deserialize, Serialize};
use std::path::Path;

/// Opaque to the window (`Version` in `src/platform/bindings/files.ts`):
/// the modification time to the nanosecond, the size and, where the system
/// has one, the file's number (a save renaming a new file into place
/// changes it even within the clock's resolution).
#[derive(Clone, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(transparent)]
pub struct Version(String);

impl Version {
    /// The version of the file open as `file`: its number read from the
    /// handle on Windows, where the metadata has none.
    pub(crate) fn of(file: &std::fs::File) -> std::io::Result<Self> {
        let meta = file.metadata()?;
        Ok(Self::from_parts(&meta, &file_number(file, &meta)?))
    }

    fn from_parts(meta: &std::fs::Metadata, number: &str) -> Self {
        let nanos = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_nanos());
        Version(format!("{nanos:x}.{:x}.{number}", meta.len()))
    }

    /// As a plugin holds it between its read and its write.
    pub(crate) fn as_token(&self) -> &str {
        &self.0
    }

    /// A token a plugin gave back.
    pub(crate) fn from_token(token: &str) -> Self {
        Version(token.to_string())
    }
}

#[cfg(unix)]
fn file_number(_file: &std::fs::File, meta: &std::fs::Metadata) -> std::io::Result<String> {
    Ok(inode(meta))
}

#[cfg(unix)]
fn inode(meta: &std::fs::Metadata) -> String {
    use std::os::unix::fs::MetadataExt;
    format!("{:x}", meta.ino())
}

/// Windows keeps a file's number (its volume and index) off the metadata:
/// asked of the handle. NTFS stamps times from a clock that may not move
/// between two quick saves, so without it a same-size save could keep
/// the version.
#[cfg(windows)]
fn file_number(file: &std::fs::File, _meta: &std::fs::Metadata) -> std::io::Result<String> {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION,
    };
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the handle is `file`'s, open for the call's length.
    unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }
        .map_err(std::io::Error::other)?;
    Ok(format!(
        "{:x}.{:x}",
        info.dwVolumeSerialNumber,
        (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow)
    ))
}

#[cfg(not(any(unix, windows)))]
fn file_number(_file: &std::fs::File, _meta: &std::fs::Metadata) -> std::io::Result<String> {
    Ok(String::new())
}

/// `path` opened only to be looked at: no read access asked, a folder as
/// well as a file, nothing kept from others (a save renaming over it).
#[cfg(windows)]
fn open_to_look(path: &Path) -> std::io::Result<std::fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    // FILE_FLAG_BACKUP_SEMANTICS: what lets a folder be opened.
    std::fs::OpenOptions::new()
        .access_mode(0)
        .custom_flags(0x0200_0000)
        .open(path)
}

#[cfg(not(any(unix, windows)))]
fn open_to_look(path: &Path) -> std::io::Result<std::fs::File> {
    std::fs::File::open(path)
}

/// Where a file stands on disk. Shape shared with `DiskState` in
/// `src/platform/bindings/files.ts`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DiskState {
    Present {
        version: Version,
    },
    /// Nothing at that path.
    Gone,
    /// There may be something, but it can't be looked at now (a drive not
    /// answering, no permission): never taken for gone, so a save never
    /// recreates a file it merely couldn't see.
    Unavailable {
        error: String,
    },
}

impl DiskState {
    pub(crate) fn of(path: &Path) -> Self {
        match Self::looked_at(path) {
            Ok(version) => DiskState::Present { version },
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => DiskState::Gone,
            Err(e) => DiskState::Unavailable {
                error: e.to_string(),
            },
        }
    }

    /// Unix has the number on the metadata: nothing is opened.
    #[cfg(unix)]
    fn looked_at(path: &Path) -> std::io::Result<Version> {
        let meta = std::fs::metadata(path)?;
        Ok(Version::from_parts(&meta, &inode(&meta)))
    }

    #[cfg(not(unix))]
    fn looked_at(path: &Path) -> std::io::Result<Version> {
        Version::of(&open_to_look(path)?)
    }

    pub(crate) fn version(&self) -> Option<&Version> {
        match self {
            DiskState::Present { version } => Some(version),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_rewritten_with_the_same_size_has_another_version() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.md");
        std::fs::write(&file, "one").unwrap();
        let first = DiskState::of(&file);
        // Same size, same second: only the save's own new file tells them apart.
        crate::atomic::write_sync(&file, "two").unwrap();
        let second = DiskState::of(&file);
        assert!(first.version().is_some());
        assert_ne!(first, second);
        assert_eq!(second, DiskState::of(&file), "a version is stable");
    }

    #[cfg(unix)]
    #[test]
    fn a_missing_file_is_gone_and_a_folder_in_the_way_is_unavailable() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(DiskState::of(&dir.path().join("none.md")), DiskState::Gone);
        let blocked = dir.path().join("file.md").join("inside.md");
        std::fs::write(dir.path().join("file.md"), "x").unwrap();
        assert!(matches!(
            DiskState::of(&blocked),
            DiskState::Unavailable { .. }
        ));
    }
}
