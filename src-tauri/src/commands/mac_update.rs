//! macOS: an update goes into the installed Textus.app in place. The
//! updater plugin swaps the whole bundle for the new one, so the folder at
//! /Applications/Textus.app is another folder afterwards; the Dock keeps
//! its icon for the folder it knew (now gone), and shows the new version as
//! a second app. Here only the bundle's `Contents` is swapped: the bundle
//! folder stays the one the Dock, Finder and LaunchServices know.
//!
//! Where that can't be done (a file system without the swap, a bundle the
//! user may not write), the plugin's own install runs, which asks for an
//! administrator's password when it must.

use std::path::{Component, Path, PathBuf};

/// Installs the verified `bytes` of `update` over the running app.
pub fn install(update: &tauri_plugin_updater::Update, bytes: &[u8]) -> Result<(), String> {
    update.verify(bytes).map_err(|e| e.to_string())?;
    let bundle = std::env::current_exe()
        .map_err(|e| e.to_string())
        .and_then(|exe| {
            tauri_plugin_updater::extract_path_from_executable(&exe).map_err(|e| e.to_string())
        })?;
    match install_contents(&bundle, bytes) {
        Ok(()) => Ok(()),
        // Nothing changed: the plugin's own way, which may ask for a password.
        Err(_) => update.install(bytes).map_err(|e| e.to_string()),
    }
}

/// Unpacks the `.app.tar.gz` in `bytes` beside `bundle` and swaps the new
/// `Contents` for the bundle's in one step. An error means nothing in
/// `bundle` changed.
pub fn install_contents(bundle: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let staged = staging_dir(bundle)?;
    let result = unpack(bytes, &staged).and_then(|()| {
        let new = staged.join("Contents");
        if !new.join("Info.plist").is_file() {
            return Err(std::io::Error::other(
                "the update has no Contents/Info.plist",
            ));
        }
        swap(&new, &bundle.join("Contents"))
    });
    // After the swap the old Contents is the staged one.
    let _ = std::fs::remove_dir_all(&staged);
    result?;
    // LaunchServices reads the bundle's Info.plist again when it changes.
    let _ = std::process::Command::new("/usr/bin/touch")
        .arg(bundle)
        .status();
    Ok(())
}

/// A new folder on the bundle's volume (the swap is within one): the
/// system's temporary folder when it is there, else beside the bundle.
fn staging_dir(bundle: &Path) -> std::io::Result<PathBuf> {
    use std::os::unix::fs::MetadataExt;
    let dev = std::fs::metadata(bundle)?.dev();
    let root = [
        Some(std::env::temp_dir()),
        bundle.parent().map(Path::to_path_buf),
    ]
    .into_iter()
    .flatten()
    .find(|dir| std::fs::metadata(dir).is_ok_and(|m| m.dev() == dev))
    .ok_or_else(|| std::io::Error::other("no folder on the app's volume"))?;
    // Its own name each time: two installs never share one.
    static MADE: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let n = MADE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let dir = root.join(format!(".textus-update-{}-{n}", std::process::id()));
    std::fs::create_dir(&dir)?;
    Ok(dir)
}

/// The archive's `Textus.app/...` entries, into `into/...`.
fn unpack(bytes: &[u8], into: &Path) -> std::io::Result<()> {
    let mut archive = tar::Archive::new(flate2::read::GzDecoder::new(bytes));
    archive.set_preserve_permissions(true);
    for entry in archive.entries()? {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let inner: PathBuf = path.components().skip(1).collect();
        if inner.as_os_str().is_empty() {
            continue;
        }
        if !inner
            .components()
            .all(|c| matches!(c, Component::Normal(_)))
        {
            return Err(std::io::Error::other(format!(
                "an entry outside the app: {}",
                path.display()
            )));
        }
        let to = into.join(&inner);
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        entry.unpack(&to)?;
    }
    Ok(())
}

/// Exchanges the two folders at once: neither path is ever missing.
fn swap(a: &Path, b: &Path) -> std::io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let a = CString::new(a.as_os_str().as_bytes())?;
    let b = CString::new(b.as_os_str().as_bytes())?;
    // SAFETY: both are NUL-terminated strings that outlive the call, which
    // only reads them.
    let done = unsafe { libc::renamex_np(a.as_ptr(), b.as_ptr(), libc::RENAME_SWAP) };
    if done == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::MetadataExt;

    fn app_archive(files: &[(&str, &str)]) -> Vec<u8> {
        let gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        let mut tar = tar::Builder::new(gz);
        for (name, text) in files {
            let mut header = tar::Header::new_gnu();
            header.set_size(text.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            tar.append_data(&mut header, format!("Textus.app/{name}"), text.as_bytes())
                .unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap()
    }

    #[test]
    fn the_bundle_folder_stays_the_one_the_dock_knows() {
        let dir = tempfile::tempdir().unwrap();
        let bundle = dir.path().join("Textus.app");
        std::fs::create_dir_all(bundle.join("Contents/MacOS")).unwrap();
        std::fs::write(bundle.join("Contents/Info.plist"), "old").unwrap();
        std::fs::write(bundle.join("Contents/MacOS/gone"), "old").unwrap();
        let before = std::fs::metadata(&bundle).unwrap().ino();

        let bytes = app_archive(&[
            ("Contents/Info.plist", "new"),
            ("Contents/MacOS/textus", "new"),
        ]);
        install_contents(&bundle, &bytes).unwrap();

        assert_eq!(std::fs::metadata(&bundle).unwrap().ino(), before);
        let read = |p: &str| std::fs::read_to_string(bundle.join(p)).unwrap();
        assert_eq!(read("Contents/Info.plist"), "new");
        assert_eq!(read("Contents/MacOS/textus"), "new");
        assert!(!bundle.join("Contents/MacOS/gone").exists());
    }

    #[test]
    fn an_archive_without_an_app_leaves_the_bundle_alone() {
        let dir = tempfile::tempdir().unwrap();
        let bundle = dir.path().join("Textus.app");
        std::fs::create_dir_all(bundle.join("Contents")).unwrap();
        std::fs::write(bundle.join("Contents/Info.plist"), "old").unwrap();

        let bytes = app_archive(&[("Contents/README", "not an app")]);
        assert!(install_contents(&bundle, &bytes).is_err());
        let plist = std::fs::read_to_string(bundle.join("Contents/Info.plist")).unwrap();
        assert_eq!(plist, "old");
    }
}
