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

/// A UNC path (`\\server\share`); a drive letter mapped to a share is not
/// told apart here.
#[cfg(windows)]
pub(crate) fn is_network(path: &Path) -> bool {
    let text = path.to_string_lossy();
    (text.starts_with(r"\\") && !text.starts_with(r"\\?\")) || text.starts_with(r"\\?\UNC\")
}

#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
pub(crate) fn is_network(_path: &Path) -> bool {
    false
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
