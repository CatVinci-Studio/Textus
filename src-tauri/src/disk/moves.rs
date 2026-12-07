//! Where the app itself moved files this run: a save that was on its way
//! while the tree, a plugin or the AI renamed the file (or a folder above
//! it) writes it at its new place instead of bringing the old name back. A
//! record is only followed to a file whose version is still the one the
//! save expected (`documents::write_document`), so a stale one can't send
//! a write to the wrong file.

use crate::locks::locked;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Each move made, from where to where, chains folded: `a -> b` then
/// `b -> c` is kept as `a -> c` and `b -> c`. As many as the user and
/// plugins moved this run; a few hundred bytes each.
static MOVED: Mutex<Vec<(PathBuf, PathBuf)>> = Mutex::new(Vec::new());

/// The app moved `from` (a file or a folder) to `to`.
pub(crate) fn note(from: &Path, to: &Path) {
    let mut moved = locked(&MOVED);
    for (_, there) in moved.iter_mut() {
        if let Ok(rest) = there.strip_prefix(from) {
            *there = joined(to, rest);
        }
    }
    moved.retain(|(a, b)| a != b && a != from);
    moved.push((from.to_path_buf(), to.to_path_buf()));
}

/// Where the app moved `path` to, by its own or a folder's move; None when
/// it didn't.
pub(crate) fn follow(path: &Path) -> Option<PathBuf> {
    let moved = locked(&MOVED);
    // The newest move that took it: its own, or the nearest folder's.
    moved
        .iter()
        .rev()
        .find_map(|(from, to)| Some(joined(to, path.strip_prefix(from).ok()?)))
}

fn joined(base: &Path, rest: &Path) -> PathBuf {
    if rest.as_os_str().is_empty() {
        base.to_path_buf()
    } else {
        base.join(rest)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_followed_through_its_own_and_its_folders_moves() {
        let root = Path::new("/moves-test");
        note(&root.join("a.md"), &root.join("b.md"));
        note(&root.join("b.md"), &root.join("sub/b.md"));
        assert_eq!(follow(&root.join("a.md")), Some(root.join("sub/b.md")));
        note(&root.join("sub"), &root.join("other"));
        assert_eq!(follow(&root.join("a.md")), Some(root.join("other/b.md")));
        assert_eq!(
            follow(&root.join("sub/c.md")),
            Some(root.join("other/c.md"))
        );
        assert_eq!(follow(&root.join("never-moved.md")), None);
    }

    #[test]
    fn moving_back_and_forth_leaves_no_loop() {
        let root = Path::new("/moves-loop");
        note(&root.join("x.md"), &root.join("y.md"));
        note(&root.join("y.md"), &root.join("x.md"));
        assert_eq!(follow(&root.join("y.md")), Some(root.join("x.md")));
        assert_eq!(follow(&root.join("x.md")), None);
    }
}
