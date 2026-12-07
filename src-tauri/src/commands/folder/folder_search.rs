//! The Search page's text search, as the query is typed: a search the next
//! keystroke has replaced stops at its next file, and a query that only grew
//! looks again only in the files the last one found, until the disk hub
//! says something under its folder changed.

use crate::plugins::workspace::{
    needle_of, search_files, SearchBounds, SearchResult, MAX_SEARCH_HITS, SEARCH_TIME,
};
use crate::walk::WalkedFile;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Instant;

/// A finished search that found everything it could: where it found it.
struct Found {
    root: PathBuf,
    needle: String,
    files: Vec<WalkedFile>,
}

/// One window's searches: the latest one's number, and the last that
/// finished whole.
#[derive(Default)]
pub(super) struct Searches {
    latest: AtomicU64,
    found: Mutex<Option<Found>>,
}

static WINDOWS: LazyLock<Mutex<HashMap<String, Arc<Searches>>>> = LazyLock::new(Default::default);

/// The searches of the window labelled `label`.
pub(super) fn of_window(label: &str) -> Arc<Searches> {
    crate::disk::tell_caches();
    let mut all = WINDOWS.lock().unwrap_or_else(|e| e.into_inner());
    all.entry(label.to_string()).or_default().clone()
}

/// Something changed at `path`: a search under a folder holding it looks
/// at every file again.
pub(crate) fn forget_under(path: &Path) {
    forget_where(|root| path.starts_with(root));
}

/// Anything may have changed except under `reported` (folders whose
/// changes the system reports whole): searches elsewhere look again.
pub(crate) fn forget_outside(reported: &[PathBuf]) {
    forget_where(|root| !reported.iter().any(|r| root.starts_with(r)));
}

fn forget_where(stale: impl Fn(&Path) -> bool) {
    let all = WINDOWS.lock().unwrap_or_else(|e| e.into_inner());
    for searches in all.values() {
        if let Ok(mut found) = searches.found.lock() {
            if found.as_ref().is_some_and(|f| stale(&f.root)) {
                *found = None;
            }
        }
    }
}

/// The window labelled `label` is gone, and its last search's files with it.
#[cfg(desktop)]
pub(super) fn window_gone(label: &str) {
    WINDOWS
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(label);
}

impl Searches {
    /// The lines under `root` holding `query`. Typing makes a search per
    /// keystroke; one overtaken by a newer stops at its next file (its
    /// answer, cut short, is no longer wanted), so they never pile up.
    pub(super) fn search(&self, root: &Path, query: &str) -> SearchResult {
        let mine = self.latest.fetch_add(1, Ordering::SeqCst) + 1;
        let needle = needle_of(query);
        let stop = || self.latest.load(Ordering::SeqCst) != mine;
        let bounds = SearchBounds {
            limit: MAX_SEARCH_HITS,
            deadline: Instant::now() + SEARCH_TIME,
            stop: &stop,
        };
        if needle.is_empty() {
            return search_files(Vec::new(), false, &needle, &bounds);
        }
        // A longer query's lines hold the shorter one: only the files that
        // held it can hold them.
        let narrowed = self.found.lock().ok().and_then(|found| {
            found
                .as_ref()
                .filter(|f| f.root == root && needle.contains(f.needle.as_str()))
                .map(|f| f.files.clone())
        });
        let (files, cut) = match narrowed {
            Some(files) => (files, false),
            None => {
                let walk =
                    crate::walk::walk(root, &crate::walk::LIMITS, crate::extract::is_text_document);
                (walk.files, walk.truncated)
            }
        };
        let result = search_files(files, cut, &needle, &bounds);
        if !stop() {
            if let Ok(mut found) = self.found.lock() {
                *found = (!result.truncated).then(|| Found {
                    root: root.to_path_buf(),
                    needle,
                    files: result.files(),
                });
            }
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::plugins::workspace::search_in;

    fn lines(result: &SearchResult) -> Vec<(String, u32)> {
        result
            .hits
            .iter()
            .map(|h| (h.rel().to_string(), h.line()))
            .collect()
    }

    #[test]
    fn a_closed_windows_searches_go_with_it() {
        let label = "folder-search-gone";
        let searches = of_window(label);
        assert!(Arc::ptr_eq(&searches, &of_window(label)));
        window_gone(label);
        let held = WINDOWS.lock().unwrap();
        assert!(!held.contains_key(label));
    }

    #[test]
    fn a_query_typed_letter_by_letter_finds_what_a_whole_search_finds() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for (name, text) in [
            ("a.md", "Lorem ipsum\nlore\nnothing"),
            ("b.md", "LOREM\nlo and behold"),
            ("c.md", "no match here"),
            ("sub/d.md", "a lorem b lorem\nloremipsum"),
        ] {
            let path = root.join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, text).unwrap();
        }
        let searches = Searches::default();
        let far = Instant::now() + SEARCH_TIME;
        for query in [
            "l", "lo", "lor", "lore", "lorem", "lorem ", "lorem i", "ore",
        ] {
            let whole = search_in(root, query, MAX_SEARCH_HITS, far);
            assert_eq!(
                lines(&searches.search(root, query)),
                lines(&whole),
                "{query}"
            );
        }
    }

    #[test]
    fn a_query_that_grew_looks_only_where_the_last_one_found() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a.md"), "call Ann").unwrap();
        std::fs::write(root.join("b.md"), "nothing").unwrap();
        let searches = Searches::default();
        assert_eq!(searches.search(root, "call").hits.len(), 1);
        // Written after the first search: not looked at by the next.
        std::fs::write(root.join("b.md"), "call Ann").unwrap();
        assert_eq!(searches.search(root, "call a").hits.len(), 1);
        // A query that isn't longer walks the folder again.
        assert_eq!(searches.search(root, "ann").hits.len(), 2);
    }

    /// Narrowed until the disk hub says a file under the folder changed:
    /// then every file is looked at again, however soon.
    #[test]
    fn a_change_under_the_folder_widens_the_next_search_again() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a.md"), "call Ann").unwrap();
        std::fs::write(root.join("b.md"), "nothing").unwrap();
        let label = "folder-search-changed";
        let searches = of_window(label);
        assert_eq!(searches.search(root, "call").hits.len(), 1);
        std::fs::write(root.join("b.md"), "call Ann").unwrap();
        forget_under(&root.join("elsewhere-not").join("x.md"));
        forget_under(&root.join("b.md"));
        assert_eq!(searches.search(root, "call a").hits.len(), 2);
        window_gone(label);
    }

    #[test]
    fn an_overtaken_search_stops_at_its_next_file() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for name in ["a.md", "b.md", "c.md"] {
            std::fs::write(root.join(name), "call").unwrap();
        }
        let files = crate::walk::walk(root, &crate::walk::LIMITS, |_| true).files;
        // Overtaken once the first file is read.
        let asked = std::cell::Cell::new(0);
        let stop = || {
            asked.set(asked.get() + 1);
            asked.get() > 1
        };
        let bounds = SearchBounds {
            limit: MAX_SEARCH_HITS,
            deadline: Instant::now() + SEARCH_TIME,
            stop: &stop,
        };
        let result = search_files(files, false, "call", &bounds);
        assert_eq!(result.hits.len(), 1);
        assert!(result.truncated);
    }
}
