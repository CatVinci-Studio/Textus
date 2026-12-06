//! What a save keeps of the file it replaces beyond its permissions: the
//! new text goes into a new file, which would otherwise come without the
//! old one's Finder tags and other extended attributes, its ACL and its
//! creation date (Explorer's too).

use std::path::Path;

/// The extended attributes, ACL and creation date of `original` onto
/// `copy`, the file about to replace it. Best effort: a save is not
/// refused for them. Not the mode, flags or times as a whole (copyfile's
/// STAT): the save's own modification time is how a change is told.
#[cfg(target_vendor = "apple")]
pub(super) fn carry_over(original: &Path, copy: &std::fs::File) {
    use std::os::fd::AsRawFd;
    let Ok(from) = std::fs::File::open(original) else {
        return;
    };
    unsafe {
        libc::fcopyfile(
            from.as_raw_fd(),
            copy.as_raw_fd(),
            std::ptr::null_mut(),
            libc::COPYFILE_ACL | libc::COPYFILE_XATTR,
        );
    }
    let Ok(since) = from
        .metadata()
        .and_then(|m| m.created())
        .map(|c| c.duration_since(std::time::UNIX_EPOCH))
    else {
        return;
    };
    let Ok(since) = since else { return };
    let mut list = libc::attrlist {
        bitmapcount: libc::ATTR_BIT_MAP_COUNT,
        reserved: 0,
        commonattr: libc::ATTR_CMN_CRTIME,
        volattr: 0,
        dirattr: 0,
        fileattr: 0,
        forkattr: 0,
    };
    let mut created = libc::timespec {
        tv_sec: since.as_secs() as libc::time_t,
        tv_nsec: since.subsec_nanos() as libc::c_long,
    };
    unsafe {
        libc::fsetattrlist(
            copy.as_raw_fd(),
            (&mut list as *mut libc::attrlist).cast(),
            (&mut created as *mut libc::timespec).cast(),
            std::mem::size_of::<libc::timespec>(),
            0,
        );
    }
}

/// Elsewhere the mode, kept by the caller, is what there is to keep;
/// Windows keeps the rest as it replaces the file ([`replace`]).
#[cfg(not(target_vendor = "apple"))]
pub(super) fn carry_over(_original: &Path, _copy: &std::fs::File) {}

/// `tmp` put in `target`'s place. `existed`: a file is replaced, whose
/// attributes, ACL, streams and creation date Windows' ReplaceFileW keeps
/// on the new text.
#[cfg(windows)]
pub(super) fn replace(tmp: &Path, target: &Path, existed: bool) -> std::io::Result<()> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Storage::FileSystem::{ReplaceFileW, REPLACEFILE_IGNORE_MERGE_ERRORS};
    if existed {
        let done = unsafe {
            ReplaceFileW(
                &HSTRING::from(target),
                &HSTRING::from(tmp),
                PCWSTR::null(),
                REPLACEFILE_IGNORE_MERGE_ERRORS,
                None,
                None,
            )
        };
        // Without a backup name every failure leaves both files under
        // their own names (some network shares refuse it): renamed then.
        if done.is_ok() {
            return Ok(());
        }
    }
    std::fs::rename(tmp, target)
}

#[cfg(not(windows))]
pub(super) fn replace(tmp: &Path, target: &Path, _existed: bool) -> std::io::Result<()> {
    std::fs::rename(tmp, target)
}
