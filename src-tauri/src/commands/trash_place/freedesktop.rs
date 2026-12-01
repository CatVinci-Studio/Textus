//! The freedesktop.org Trash, written by the app itself on Linux so that
//! moving an item there gives back where it went: the `trash` crate's
//! delete says nothing, and finding the item afterwards meant listing the
//! whole Trash before and after and diffing - racing any other app that
//! trashed something meanwhile. Here the item's `.trashinfo` is made
//! first, exclusively, under a name no one else holds; the item is then
//! renamed to that name in `files/`. Its place is that path, which an undo
//! renames back from (`put_back`).
//!
//! Spec: <https://specifications.freedesktop.org/trash-spec/latest/>.
//! Only the home Trash (`$XDG_DATA_HOME/Trash`) and a volume's own
//! `$topdir/.Trash-$uid` are used; an item on a volume with neither
//! (another device, no writable top) is refused with `noTrash`, which the
//! tree asks about. Compiled on every Unix so its tests run on the Mac; on
//! Linux it is the tree's Trash (see `trash_place.rs`). Needs a Linux
//! desktop to check against a file manager's view of the Trash.

#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

use percent_encoding::{percent_encode, AsciiSet, CONTROLS};
use std::io::{self, Write};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};

/// A Trash folder: `files/` holds the items, `info/` their `.trashinfo`.
pub(crate) struct TrashDir {
    root: PathBuf,
}

/// What a `Path=` value escapes: as a URL path, "/" kept.
const PATH_SET: &AsciiSet = &CONTROLS
    .add(b' ')
    .add(b'"')
    .add(b'#')
    .add(b'%')
    .add(b'<')
    .add(b'>')
    .add(b'?')
    .add(b'[')
    .add(b']')
    .add(b'`')
    .add(b'{')
    .add(b'}');

impl TrashDir {
    pub(crate) fn at(root: PathBuf) -> Self {
        TrashDir { root }
    }

    fn files(&self) -> PathBuf {
        self.root.join("files")
    }

    fn info(&self) -> PathBuf {
        self.root.join("info")
    }

    /// `path` moved into this Trash, its deletion noted as `deleted`
    /// (`YYYY-MM-DDThh:mm:ss`, local time): where it is now.
    pub(crate) fn put(&self, path: &Path, deleted: &str) -> io::Result<PathBuf> {
        std::fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(self.files())?;
        std::fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(self.info())?;
        let name = path
            .file_name()
            .ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
        // By its bytes: a name in no encoding is recorded as it is.
        let original = percent_encode(path.as_os_str().as_bytes(), PATH_SET).to_string();
        let body = format!("[Trash Info]\nPath={original}\nDeletionDate={deleted}\n");
        for n in 1u32.. {
            let mut entry = name.to_os_string();
            if n > 1 {
                entry.push(format!(".{n}"));
            }
            let mut info_name = entry.clone();
            info_name.push(".trashinfo");
            let info = self.info().join(info_name);
            // The name is claimed by its info file, made only if no one
            // holds it: another app trashing the same name at once takes
            // the next.
            let mut file = match std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&info)
            {
                Ok(file) => file,
                Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(e) => return Err(e),
            };
            let place = self.files().join(&entry);
            let moved = file
                .write_all(body.as_bytes())
                .and_then(|()| file.sync_all())
                .and_then(|()| crate::atomic::rename_new(path, &place));
            if let Err(e) = moved {
                let _ = std::fs::remove_file(&info);
                return Err(e);
            }
            return Ok(place);
        }
        unreachable!("a free name")
    }

    /// The item at `place` (in this Trash's `files/`) put back at `path`,
    /// never over anything; its info file let go.
    pub(crate) fn put_back(&self, place: &Path, path: &Path) -> io::Result<()> {
        let entry = place
            .file_name()
            .ok_or_else(|| io::Error::from(io::ErrorKind::InvalidInput))?;
        let mut info = entry.to_os_string();
        info.push(".trashinfo");
        crate::atomic::rename_new(place, path)?;
        let _ = std::fs::remove_file(self.info().join(info));
        Ok(())
    }
}

/// The Trash `path` goes to: the home Trash on the home's device, else on
/// its volume (`topdir` where the volume's mount begins) the admin's shared
/// `$topdir/.Trash/$uid` where that is a sticky folder and no link, else
/// the volume's own `$topdir/.Trash-$uid`. None where none can be
/// (`noTrash`). What the app makes there is the user's alone (0700).
pub(crate) fn trash_for(
    path: &Path,
    home: &Path,
    topdir: impl Fn(&Path) -> Option<PathBuf>,
) -> Option<TrashDir> {
    let device = |p: &Path| std::fs::symlink_metadata(p).ok().map(|m| m.dev());
    let here = device(path)?;
    if device(home) == Some(here) {
        return Some(TrashDir::at(home.join("Trash")));
    }
    let top = topdir(path)?;
    let uid = unsafe { libc::getuid() };
    let shared = top.join(".Trash");
    let sticky = std::fs::symlink_metadata(&shared)
        .is_ok_and(|m| m.is_dir() && m.permissions().mode() & 0o1000 != 0);
    let places = sticky
        .then(|| shared.join(uid.to_string()))
        .into_iter()
        .chain([top.join(format!(".Trash-{uid}"))]);
    // Made if it isn't there; passed over where the volume can't hold it.
    places
        .filter(|own| own_folder(own).is_ok() && device(own) == Some(here))
        .map(TrashDir::at)
        .next()
}

/// `dir` made if it isn't there, the user's alone.
fn own_folder(dir: &Path) -> io::Result<()> {
    if dir.is_dir() {
        return Ok(());
    }
    std::fs::DirBuilder::new().mode(0o700).create(dir)
}

/// The home Trash's parent: `$XDG_DATA_HOME`, else `~/.local/share`.
pub(crate) fn data_home() -> Option<PathBuf> {
    std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| dirs_home().map(|h| h.join(".local/share")))
}

fn dirs_home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

/// Now, as a `.trashinfo` writes it.
pub(crate) fn deletion_date() -> String {
    chrono::Local::now().format("%Y-%m-%dT%H:%M:%S").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_item_goes_to_the_trash_with_its_info_and_comes_back() {
        let dir = tempfile::tempdir().unwrap();
        let trash = TrashDir::at(dir.path().join("Trash"));
        let file = dir.path().join("My note.md");
        std::fs::write(&file, "x").unwrap();
        let place = trash.put(&file, "2026-12-01T10:00:00").unwrap();
        assert!(!file.exists());
        assert_eq!(place, dir.path().join("Trash/files/My note.md"));
        let info =
            std::fs::read_to_string(dir.path().join("Trash/info/My note.md.trashinfo")).unwrap();
        assert!(info.contains("Path="), "{info}");
        assert!(info.contains("My%20note.md"), "{info}");
        assert!(info.contains("DeletionDate=2026-12-01T10:00:00"));
        trash.put_back(&place, &file).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "x");
        assert!(!dir.path().join("Trash/info/My note.md.trashinfo").exists());
    }

    #[test]
    fn a_name_already_in_the_trash_takes_the_next_and_each_is_told_apart() {
        let dir = tempfile::tempdir().unwrap();
        let trash = TrashDir::at(dir.path().join("Trash"));
        let a = dir.path().join("a/n.md");
        let b = dir.path().join("b/n.md");
        for f in [&a, &b] {
            std::fs::create_dir_all(f.parent().unwrap()).unwrap();
            std::fs::write(f, f.to_string_lossy().as_bytes()).unwrap();
        }
        let first = trash.put(&a, "d").unwrap();
        let second = trash.put(&b, "d").unwrap();
        assert_ne!(first, second);
        // Each place gives back its own item, whatever else was trashed.
        trash.put_back(&second, &b).unwrap();
        assert_eq!(std::fs::read_to_string(&b).unwrap(), b.to_string_lossy());
    }

    #[test]
    fn put_back_never_writes_over_what_is_there_now() {
        let dir = tempfile::tempdir().unwrap();
        let trash = TrashDir::at(dir.path().join("Trash"));
        let file = dir.path().join("n.md");
        std::fs::write(&file, "old").unwrap();
        let place = trash.put(&file, "d").unwrap();
        std::fs::write(&file, "new").unwrap();
        assert!(trash.put_back(&place, &file).is_err());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "new");
    }

    #[test]
    fn the_home_trash_holds_what_is_on_the_homes_device() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("n.md");
        std::fs::write(&file, "x").unwrap();
        let trash = trash_for(&file, dir.path(), |_| None).unwrap();
        assert_eq!(trash.root, dir.path().join("Trash"));
    }

    #[test]
    fn a_volumes_trash_is_the_admins_sticky_one_else_its_own_and_the_users_alone() {
        let dir = tempfile::tempdir().unwrap();
        let top = dir.path().to_path_buf();
        let file = top.join("n.md");
        std::fs::write(&file, "x").unwrap();
        let away = Path::new("/no/such/home");
        let uid = unsafe { libc::getuid() };
        let own = trash_for(&file, away, |_| Some(top.clone())).unwrap();
        assert_eq!(own.root, top.join(format!(".Trash-{uid}")));
        let mode = std::fs::metadata(&own.root).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o700);
        // A shared `.Trash` that isn't sticky is passed over; one that is
        // holds the user's own folder.
        std::fs::create_dir(top.join(".Trash")).unwrap();
        let again = trash_for(&file, away, |_| Some(top.clone())).unwrap();
        assert_eq!(again.root, own.root);
        let sticky = std::fs::Permissions::from_mode(0o1777);
        std::fs::set_permissions(top.join(".Trash"), sticky).unwrap();
        let shared = trash_for(&file, away, |_| Some(top.clone())).unwrap();
        assert_eq!(shared.root, top.join(".Trash").join(uid.to_string()));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_name_in_no_encoding_is_recorded_by_its_bytes() {
        use std::ffi::OsStr;
        let dir = tempfile::tempdir().unwrap();
        let trash = TrashDir::at(dir.path().join("Trash"));
        let file = dir.path().join(OsStr::from_bytes(b"n\xff.md"));
        std::fs::write(&file, "x").unwrap();
        let place = trash.put(&file, "d").unwrap();
        assert_eq!(place.file_name(), file.file_name());
        let mut info_name = file.file_name().unwrap().to_os_string();
        info_name.push(".trashinfo");
        let info = std::fs::read_to_string(dir.path().join("Trash/info").join(info_name)).unwrap();
        assert!(info.contains("n%FF.md"), "{info}");
    }
}
