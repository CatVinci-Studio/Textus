//! The open folder's Markdown documents for a plugin with `files.read`, in one
//! call: all with their text, or the lines matching a search. Walked as the
//! sidebar walks, so hidden and ignored files are left out.

use super::access::checked_root;
use serde::Serialize;
use std::path::Path;
use std::time::{Duration, Instant};

/// A document larger than this is left out: no notes file is.
pub(super) const MAX_DOCUMENT_BYTES: u64 = 4 * 1024 * 1024;
/// The most text `plugin_fs_documents` hands over at once.
const MAX_TOTAL_BYTES: u64 = 64 * 1024 * 1024;
/// The most matching lines a search returns, whatever it asks.
pub(crate) const MAX_SEARCH_HITS: usize = 1000;
/// How long a search reads before it stops.
pub(crate) const SEARCH_TIME: Duration = Duration::from_secs(5);

/// One document and its text.
#[derive(Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDocument {
    path: String,
    /// From the folder, `/`-separated.
    rel: String,
    text: String,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceDocuments {
    documents: Vec<WorkspaceDocument>,
    /// The folder holds more than was read: a limit was reached.
    truncated: bool,
}

pub(crate) fn documents_in(root: &Path) -> WorkspaceDocuments {
    let walk = crate::walk::walk(root, &crate::walk::LIMITS, crate::extract::is_markdown);
    let mut truncated = walk.truncated;
    let mut total = 0;
    let mut documents = Vec::new();
    for file in walk.files {
        let size = std::fs::metadata(&file.path).map_or(0, |m| m.len());
        if size > MAX_DOCUMENT_BYTES {
            continue;
        }
        if total + size > MAX_TOTAL_BYTES {
            truncated = true;
            break;
        }
        // Not UTF-8: not a document of ours.
        let Ok(text) = std::fs::read_to_string(&file.path) else {
            continue;
        };
        total += size;
        documents.push(WorkspaceDocument {
            path: file.path.to_string_lossy().to_string(),
            rel: file.rel,
            text,
        });
    }
    WorkspaceDocuments {
        documents,
        truncated,
    }
}

/// Every Markdown document in the folder, in the sidebar's order, with its text.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_documents(
    app: tauri::AppHandle,
    id: String,
    root: String,
) -> Result<WorkspaceDocuments, String> {
    checked_root(&app, &id, &root)?;
    tokio::task::spawn_blocking(move || documents_in(Path::new(&root)))
        .await
        .map_err(|e| e.to_string())
}

/// A line that holds what was searched for.
#[derive(Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    path: String,
    rel: String,
    /// 1-based.
    line: u32,
    /// The line around the match: a long one cut, with "…".
    text: String,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub(crate) hits: Vec<SearchHit>,
    /// There may be more: the limit or the time was reached first.
    pub(crate) truncated: bool,
}

#[cfg(test)]
impl SearchHit {
    pub(crate) fn rel(&self) -> &str {
        &self.rel
    }
    pub(crate) fn line(&self) -> u32 {
        self.line
    }
}

impl SearchResult {
    /// The files the hits are in, each once, in their order.
    pub(crate) fn files(&self) -> Vec<crate::walk::WalkedFile> {
        let mut files: Vec<crate::walk::WalkedFile> = Vec::new();
        for hit in &self.hits {
            if files.last().is_none_or(|f| f.rel != hit.rel) {
                files.push(crate::walk::WalkedFile {
                    path: hit.path.clone().into(),
                    rel: hit.rel.clone(),
                });
            }
        }
        files
    }
}

/// How far a search goes: at most `limit` lines, until `deadline`, and not
/// past a file once `stop` says it is no longer wanted.
pub(crate) struct SearchBounds<'a> {
    pub limit: usize,
    pub deadline: Instant,
    pub stop: &'a dyn Fn() -> bool,
}

/// The lowercased query a search looks for; empty for nothing to find.
pub(crate) fn needle_of(query: &str) -> String {
    query.trim().to_lowercase()
}

pub(crate) fn search_in(root: &Path, query: &str, limit: usize, deadline: Instant) -> SearchResult {
    let needle = needle_of(query);
    if needle.is_empty() {
        return SearchResult {
            hits: Vec::new(),
            truncated: false,
        };
    }
    let walk = crate::walk::walk(root, &crate::walk::LIMITS, crate::extract::is_text_document);
    let bounds = SearchBounds {
        limit,
        deadline,
        stop: &|| false,
    };
    search_files(walk.files, walk.truncated, &needle, &bounds)
}

/// The lines of `files` holding `needle` (lowercased), in their order.
/// `truncated` says the files are not all there are.
pub(crate) fn search_files(
    files: Vec<crate::walk::WalkedFile>,
    mut truncated: bool,
    needle: &str,
    bounds: &SearchBounds,
) -> SearchResult {
    let mut hits = Vec::new();
    'files: for file in files {
        if Instant::now() >= bounds.deadline || (bounds.stop)() {
            truncated = true;
            break;
        }
        let size = std::fs::metadata(&file.path).map_or(0, |m| m.len());
        if size > MAX_DOCUMENT_BYTES {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&file.path) else {
            continue;
        };
        // Lowercased once for the file, not line by line: most files hold
        // no match, and are then passed over in one scan. Lowercasing makes
        // and takes no line breaks, so the lines pair up.
        let lower = text.to_lowercase();
        if !lower.contains(needle) {
            continue;
        }
        for (at, (line, lower)) in text.lines().zip(lower.lines()).enumerate() {
            if !lower.contains(needle) {
                continue;
            }
            if hits.len() == bounds.limit {
                truncated = true;
                break 'files;
            }
            hits.push(SearchHit {
                path: file.path.to_string_lossy().to_string(),
                rel: file.rel.clone(),
                line: at as u32 + 1,
                text: crate::excerpt::around(line, lower, needle),
            });
        }
    }
    SearchResult { hits, truncated }
}

/// The folder's documents' lines holding `query`, ignoring case, in the
/// sidebar's order: at most `limit` (and MAX_SEARCH_HITS).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_fs_search(
    app: tauri::AppHandle,
    id: String,
    root: String,
    query: String,
    limit: Option<u32>,
) -> Result<SearchResult, String> {
    checked_root(&app, &id, &root)?;
    let limit = limit.map_or(200, |n| n as usize).clamp(1, MAX_SEARCH_HITS);
    tokio::task::spawn_blocking(move || {
        search_in(
            Path::new(&root),
            &query,
            limit,
            Instant::now() + SEARCH_TIME,
        )
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::write(root.join("a.md"), "# A\n\nSee [[B]].\n- [ ] Call Ann\n").unwrap();
        std::fs::create_dir(root.join("sub")).unwrap();
        std::fs::write(root.join("sub/b.markdown"), "B, calling back.\n").unwrap();
        std::fs::write(root.join("notes.txt"), "call me").unwrap();
        std::fs::create_dir(root.join(".hidden")).unwrap();
        std::fs::write(root.join(".hidden/c.md"), "call").unwrap();
        dir
    }

    #[test]
    fn documents_are_the_folders_markdown_with_their_text() {
        let dir = folder();
        let found = documents_in(dir.path());
        let rels: Vec<_> = found.documents.iter().map(|d| d.rel.as_str()).collect();
        assert_eq!(rels, ["sub/b.markdown", "a.md"]);
        assert!(found.documents[1].text.contains("[[B]]"));
        assert!(!found.truncated);
    }

    #[test]
    fn a_search_finds_lines_ignoring_case_and_stops_at_its_limit() {
        let dir = folder();
        let far = Instant::now() + SEARCH_TIME;
        let found = search_in(dir.path(), "CALL", 10, far);
        let lines: Vec<_> = found
            .hits
            .iter()
            .map(|h| (h.rel.as_str(), h.line))
            .collect();
        // A plain-text note is searched as it opens: a document.
        assert!(lines.contains(&("notes.txt", 1)));
        assert!(lines.contains(&("a.md", 4)) && lines.contains(&("sub/b.markdown", 1)));
        assert_eq!(found.hits[1].text, "- [ ] Call Ann");
        assert!(!found.truncated);
        let one = search_in(dir.path(), "call", 1, far);
        assert_eq!(one.hits.len(), 1);
        assert!(one.truncated);
        assert!(search_in(dir.path(), "  ", 10, far).hits.is_empty());
    }

    #[test]
    fn a_file_lowercased_whole_gives_the_lines_lowercasing_each_gives() {
        let dir = tempfile::tempdir().unwrap();
        // A final sigma at a line's end, letters that lowercase longer
        // (İ), CRLF line ends, two matches on a line, an empty line.
        let text = "ΟΔΟΣ\r\nİstanbul odos\r\n\nοδοσ ΟΔΟΣ odoς\nlast ΟΔΟΣ";
        std::fs::write(dir.path().join("a.md"), text).unwrap();
        let far = Instant::now() + SEARCH_TIME;
        for query in ["οδος", "οδοσ", "odos", "i̇stanbul", "ς"] {
            let found = search_in(dir.path(), query, 10, far);
            let needle = query.to_lowercase();
            let expected: Vec<_> = text
                .lines()
                .enumerate()
                .filter(|(_, line)| line.to_lowercase().contains(&needle))
                .map(|(at, line)| {
                    let lower = line.to_lowercase();
                    (at as u32 + 1, crate::excerpt::around(line, &lower, &needle))
                })
                .collect();
            let got: Vec<_> = found
                .hits
                .iter()
                .map(|h| (h.line, h.text.clone()))
                .collect();
            assert_eq!(got, expected, "{query}");
        }
    }
}
