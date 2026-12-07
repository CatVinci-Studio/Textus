//! Recently opened files and folders, backing File > Open Recent: lists in
//! the UI state, most recent first. Whoever shows them (the menu) listens.

use serde_json::{json, Map};
use std::sync::OnceLock;

const MAX_RECENT_FILES: usize = 10;
/// Fewer folders than files: a writer keeps a handful of projects, and they
/// sit above the files in the same submenu.
const MAX_RECENT_FOLDERS: usize = 5;

const FILES_LIST: &str = "recentFiles";
const FOLDERS_LIST: &str = "recentFolders";

static CHANGED: OnceLock<fn()> = OnceLock::new();

/// Who is told after a list changes (the app's File > Open Recent menu).
pub fn listen(changed: fn()) {
    let _ = CHANGED.set(changed);
}

fn changed() {
    if let Some(changed) = CHANGED.get() {
        changed();
    }
}

fn read_list(name: &str) -> Vec<String> {
    let Some(stores) = crate::settings::stores() else {
        return Vec::new();
    };
    let (state, _) = stores.ui_state.snapshot();
    state
        .get(name)
        .and_then(|list| serde_json::from_value(list.clone()).ok())
        .unwrap_or_default()
}

fn write_list(name: &str, list: &[String]) {
    if let Some(stores) = crate::settings::stores() {
        let mut patch = Map::new();
        patch.insert(name.into(), json!(list));
        stores.ui_state.patch(&patch);
    }
}

/// `list` with `path` moved to the front, at most `max` long.
fn push_front(mut list: Vec<String>, path: String, max: usize) -> Vec<String> {
    list.retain(|p| p != &path);
    list.insert(0, path);
    list.truncate(max);
    list
}

pub fn read_recent_files() -> Vec<String> {
    read_list(FILES_LIST)
}

pub fn read_recent_folders() -> Vec<String> {
    read_list(FOLDERS_LIST)
}

/// The entries of a recent list that are still there, for showing. The list
/// keeps the rest: a folder on a drive that isn't plugged in comes back.
pub fn still_there(list: Vec<String>) -> Vec<String> {
    list.into_iter()
        .filter(|path| std::path::Path::new(path).exists())
        .collect()
}

pub fn add_file(path: String) {
    let list = push_front(read_recent_files(), path, MAX_RECENT_FILES);
    write_list(FILES_LIST, &list);
    changed();
}

pub fn add_folder(path: String) {
    let list = push_front(read_recent_folders(), path, MAX_RECENT_FOLDERS);
    write_list(FOLDERS_LIST, &list);
    changed();
}

/// One entry taken off both lists: the start page's × beside it.
pub fn remove(path: &str) {
    for name in [FILES_LIST, FOLDERS_LIST] {
        let mut list = read_list(name);
        list.retain(|p| p != path);
        write_list(name, &list);
    }
    changed();
}

/// Clear Menu empties both lists: it is one submenu to the user.
pub fn clear() {
    write_list(FILES_LIST, &[]);
    write_list(FOLDERS_LIST, &[]);
    changed();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| (*s).to_string()).collect()
    }

    #[test]
    fn a_deleted_folder_is_not_shown() {
        let dir = std::env::temp_dir().join(format!("textus-recent-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let here = dir.to_string_lossy().to_string();
        let gone = dir.join("gone").to_string_lossy().to_string();
        assert_eq!(still_there(vec![gone, here.clone()]), vec![here]);
        let _ = std::fs::remove_dir(&dir);
    }

    #[test]
    fn reopening_an_entry_moves_it_to_the_top_without_a_duplicate() {
        assert_eq!(
            push_front(list(&["/a", "/b", "/c"]), "/b".into(), 5),
            list(&["/b", "/a", "/c"])
        );
    }

    #[test]
    fn the_oldest_entry_drops_off_at_the_limit() {
        assert_eq!(
            push_front(list(&["/a", "/b"]), "/c".into(), 2),
            list(&["/c", "/a"])
        );
    }
}
