//! Renames that never replace what is at the new name, and telling the
//! name taken by a file itself (another case or Unicode form of it) from
//! another file's.

use std::io;
use std::path::Path;

/// `from` renamed to `to`, refused with AlreadyExists when anything is at
/// `to` - a link to nothing too - even if it appeared after the caller
/// looked: a plain rename would replace it.
pub(crate) fn rename_new(from: &Path, to: &Path) -> io::Result<()> {
    if let Some(done) = exclusive(from, to) {
        return done;
    }
    // The disk can't refuse it itself (some network shares): looked at
    // first, which leaves only the moment between the look and the rename.
    if std::fs::symlink_metadata(to).is_ok() {
        return Err(io::ErrorKind::AlreadyExists.into());
    }
    std::fs::rename(from, to)
}

/// `from` renamed to `to`, a new name or another spelling of its own (a
/// disk that finds names either way says that one is taken - by itself).
/// Noted as the app's own move (`crate::disk::moves`), for a save on its
/// way to the old name.
pub(crate) fn rename_or_respell(from: &Path, to: &Path) -> io::Result<()> {
    let _turn = crate::disk::documents::hold(&[from, to]);
    match rename_new(from, to) {
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists && same_file(from, to) => {
            std::fs::rename(from, to)
        }
        done => done,
    }?;
    crate::disk::moves::note(from, to);
    crate::disk::hub::announce(&[from, to], None);
    Ok(())
}

#[cfg(any(target_os = "macos", target_os = "ios", target_os = "linux"))]
fn c_path(path: &Path) -> io::Result<std::ffi::CString> {
    use std::os::unix::ffi::OsStrExt;
    std::ffi::CString::new(path.as_os_str().as_bytes())
        .map_err(|_| io::ErrorKind::InvalidInput.into())
}

/// Both paths as the system takes them.
#[cfg(any(target_os = "macos", target_os = "ios", target_os = "linux"))]
fn c_paths(from: &Path, to: &Path) -> io::Result<(std::ffi::CString, std::ffi::CString)> {
    Ok((c_path(from)?, c_path(to)?))
}

/// The system's answer for `done`, or None when it says the disk can't
/// rename exclusively (`unsupported`).
#[cfg(any(target_os = "macos", target_os = "ios", target_os = "linux"))]
fn answer(done: libc::c_int, unsupported: &[i32]) -> Option<io::Result<()>> {
    if done == 0 {
        return Some(Ok(()));
    }
    let error = io::Error::last_os_error();
    match error.raw_os_error() {
        Some(code) if unsupported.contains(&code) => None,
        _ => Some(Err(error)),
    }
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
fn exclusive(from: &Path, to: &Path) -> Option<io::Result<()>> {
    let (from, to) = match c_paths(from, to) {
        Ok(both) => both,
        Err(e) => return Some(Err(e)),
    };
    let done = unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) };
    answer(done, &[libc::ENOTSUP, libc::EINVAL])
}

#[cfg(target_os = "linux")]
fn exclusive(from: &Path, to: &Path) -> Option<io::Result<()>> {
    let (from, to) = match c_paths(from, to) {
        Ok(both) => both,
        Err(e) => return Some(Err(e)),
    };
    const RENAME_NOREPLACE: libc::c_uint = 1;
    // The syscall, not glibc's wrapper, which older glibc lacks.
    let done = unsafe {
        libc::syscall(
            libc::SYS_renameat2,
            libc::AT_FDCWD,
            from.as_ptr(),
            libc::AT_FDCWD,
            to.as_ptr(),
            RENAME_NOREPLACE,
        )
    } as libc::c_int;
    // ENOSYS: a kernel before 3.15; EINVAL: a filesystem without the flag.
    answer(done, &[libc::ENOSYS, libc::EINVAL])
}

/// Android before 11 kills an app making a system call its filter doesn't
/// list, renameat2 among them: the look-then-rename there.
#[cfg(target_os = "android")]
fn exclusive(_from: &Path, _to: &Path) -> Option<io::Result<()>> {
    None
}

#[cfg(windows)]
fn exclusive(from: &Path, to: &Path) -> Option<io::Result<()>> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};
    // No MOVEFILE_REPLACE_EXISTING: a name taken fails. No COPY_ALLOWED
    // either, so another disk still says so, for the caller to copy.
    let done = unsafe { MoveFileExW(&HSTRING::from(from), &HSTRING::from(to), MOVE_FILE_FLAGS(0)) };
    Some(done.map_err(win32_error))
}

/// A Win32 failure as the io::Error std would give, its kind readable
/// (AlreadyExists, CrossesDevices): windows' own conversion keeps the
/// HRESULT, which no kind matches.
#[cfg(windows)]
fn win32_error(error: windows::core::Error) -> io::Error {
    let code = error.code().0 as u32;
    if code & 0xFFFF_0000 == 0x8007_0000 {
        io::Error::from_raw_os_error((code & 0xFFFF) as i32)
    } else {
        io::Error::other(error)
    }
}

/// Whether `a` and `b` are one file (one name differing only in case on a
/// disk that doesn't tell case apart).
pub(crate) fn same_file(a: &Path, b: &Path) -> bool {
    let (Ok(a_meta), Ok(b_meta)) = (std::fs::symlink_metadata(a), std::fs::symlink_metadata(b))
    else {
        // The other name isn't there at all: nothing to overwrite.
        return true;
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        a_meta.dev() == b_meta.dev() && a_meta.ino() == b_meta.ino()
    }
    // A folder can tell case apart on Windows too (fsutil's case
    // sensitivity): its volume and file index say whether it's one file.
    #[cfg(windows)]
    {
        let _ = (a_meta, b_meta);
        match (file_id(a), file_id(b)) {
            (Some(a), Some(b)) => a == b,
            _ => false,
        }
    }
}

/// The volume serial number and file index of `path` itself, a link not
/// followed.
#[cfg(windows)]
fn file_id(path: &Path) -> Option<(u32, u64)> {
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_FLAG_OPEN_REPARSE_POINT,
    };
    // Backup semantics opens a folder; no access asked, only its identity.
    let file = std::fs::OpenOptions::new()
        .access_mode(0)
        .custom_flags((FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT).0)
        .open(path)
        .ok()?;
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }.ok()?;
    let index = (u64::from(info.nFileIndexHigh) << 32) | u64::from(info.nFileIndexLow);
    Some((info.dwVolumeSerialNumber, index))
}

/// Whether moving `from` to `to` only respells its name: a change of case
/// on a disk that doesn't tell case apart, or (macOS) of Unicode form, as
/// `café` typed decomposed and composed - the name taken is its own.
pub(crate) fn respelled(from: &Path, to: &Path) -> bool {
    let lower = |p: &Path| p.to_string_lossy().to_lowercase();
    // Another form of the name is its own only if it is the same file.
    let other_form = std::fs::symlink_metadata(to).is_ok();
    (lower(from) == lower(to) || other_form) && same_file(from, to)
}
