//! The window's calls into `files::recents`: each hands over what it was
//! given. The File > Open Recent menu mirroring the lists is desktop only
//! (iOS has no menu bar): it listens to the lists there.

#[allow(unused_imports)]
pub(crate) use files::recents::*;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn add_recent_file(path: String) {
    files::recents::add_file(path)
}

#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn add_recent_folder(path: String) {
    files::recents::add_folder(path)
}

/// One entry taken off both lists: the start page's × beside it.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn remove_recent(path: String) {
    files::recents::remove(&path)
}
