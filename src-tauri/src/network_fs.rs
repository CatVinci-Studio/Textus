//! Whether a folder is on a network drive (SMB, NFS, AFP, WebDAV, a FUSE
//! mount such as a cloud drive): there every disk call is a round trip, and
//! the system's change notifications miss what other machines change, so the
//! file tree reads its open folders again now and then instead of watching.

use std::path::Path;

/// The file system types macOS names for network and FUSE mounts.
#[cfg(target_os = "macos")]
const NETWORK_TYPES: &[&str] = &[
    "smbfs", "nfs", "afpfs", "webdav", "cifs", "macfuse", "osxfuse", "fusefs", "ftp",
];

/// The `statfs` magic numbers Linux gives network and FUSE mounts: NFS,
/// SMB, CIFS, SMB2, FUSE, AFS, Coda, NCP, 9P.
#[cfg(target_os = "linux")]
const NETWORK_MAGIC: &[i64] = &[
    0x6969,
    0x517b,
    0xff53_4d42,
    0xfe53_4d42,
    0x6573_5546,
    0x5346_414f,
    0x7375_7245,
    0x564c,
    0x0102_1997,
];

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn statfs(path: &Path) -> Option<libc::statfs> {
    use std::os::unix::ffi::OsStrExt;
    let c = std::ffi::CString::new(path.as_os_str().as_bytes()).ok()?;
    let mut buf: libc::statfs = unsafe { std::mem::zeroed() };
    (unsafe { libc::statfs(c.as_ptr(), &mut buf) } == 0).then_some(buf)
}

#[cfg(target_os = "macos")]
pub(crate) fn is_network(path: &Path) -> bool {
    statfs(path).is_some_and(|fs| {
        let name = unsafe { std::ffi::CStr::from_ptr(fs.f_fstypename.as_ptr()) };
        NETWORK_TYPES.contains(&name.to_string_lossy().as_ref())
    })
}

#[cfg(target_os = "linux")]
pub(crate) fn is_network(path: &Path) -> bool {
    #[allow(clippy::unnecessary_cast)]
    statfs(path).is_some_and(|fs| NETWORK_MAGIC.contains(&(fs.f_type as i64)))
}

/// A UNC path (`\\server\share`), or a drive letter Windows says is a
/// network drive (a mapped share).
#[cfg(windows)]
pub(crate) fn is_network(path: &Path) -> bool {
    let text = path.to_string_lossy();
    let text = text.strip_prefix(r"\\?\").unwrap_or(&text);
    if text.starts_with(r"\\") || text.starts_with(r"UNC\") {
        return true;
    }
    let mut letters = text.chars();
    match (letters.next(), letters.next()) {
        (Some(letter), Some(':')) if letter.is_ascii_alphabetic() => {
            use windows::core::HSTRING;
            use windows::Win32::Storage::FileSystem::GetDriveTypeW;
            const DRIVE_REMOTE: u32 = 4;
            let root = HSTRING::from(format!("{letter}:\\"));
            unsafe { GetDriveTypeW(&root) == DRIVE_REMOTE }
        }
        _ => false,
    }
}

#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
pub(crate) fn is_network(_path: &Path) -> bool {
    false
}

/// Whether `path` is on a network drive, for the documents open from one:
/// their outside changes are checked less often. Off the async runtime, as
/// asking can wait on the share.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn on_network_drive(path: String) -> bool {
    static ASKED: std::sync::LazyLock<crate::slow_reads::SlowReads<String, bool>> =
        std::sync::LazyLock::new(Default::default);
    let key = path.clone();
    ASKED
        .read(key, move || Ok(is_network(Path::new(&path))))
        .await
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_local_folder_is_not_on_the_network() {
        let dir = tempfile::tempdir().unwrap();
        assert!(!super::is_network(dir.path()));
    }

    #[cfg(windows)]
    #[test]
    fn a_unc_path_is_on_the_network() {
        assert!(super::is_network(std::path::Path::new(
            r"\\nas\share\notes"
        )));
        assert!(!super::is_network(std::path::Path::new(r"C:\notes")));
    }
}
