//! Where links lead among a list of files the window gives: the metadata
//! index's documents, a folder before or after a rename (whose links are
//! rewritten), the files a new link may be written to. The rules are the
//! same `pick_from_index` a click follows - the one resolver; the window
//! has none of its own (`src/panels/files/link-targets.ts` asks this).

use super::{folder_of, join_rel, pick_from_index, LinkKind, VaultIndex};
use serde::{Deserialize, Serialize};

/// One link asked about: its note part as written (`parseNoteLink`'s
/// `note`), whether it is a `[[wiki link]]`, and the file it is in.
/// Shape shared with `LinkAsked` in `src/platform/bindings/files.ts`.
#[derive(Deserialize, Clone, Debug)]
#[cfg_attr(test, derive(specta::Type))]
pub struct LinkAsked {
    note: String,
    wiki: bool,
    from: String,
}

/// Where a link leads: the file, or for one that isn't among the files,
/// where following it makes it (a wiki link's folder from the root, else
/// beside the linking file). Shape shared with `LinkTarget` in
/// `src/platform/bindings/files.ts`.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[cfg_attr(test, derive(specta::Type))]
pub struct LinkTarget {
    pub(crate) path: String,
    pub(crate) exists: bool,
}

/// `path` with "/" and without a Windows verbatim prefix, as compared.
fn slashed(path: &str) -> String {
    path.strip_prefix(r"\\?\")
        .unwrap_or(path)
        .replace('\\', "/")
}

/// `path` from `root` (both slashed); as it is when outside it.
fn relative<'a>(root: &str, path: &'a str) -> &'a str {
    path.strip_prefix(root)
        .and_then(|rest| rest.strip_prefix('/'))
        .unwrap_or(path)
}

/// Where each of `asked` leads among `files` (absolute paths under `root`);
/// None for a link that leads above the root.
pub(crate) fn resolve_among(
    root: &str,
    files: &[String],
    asked: &[LinkAsked],
) -> Vec<Option<LinkTarget>> {
    let root = slashed(root).trim_end_matches('/').to_string();
    let rel: Vec<String> = files
        .iter()
        .map(|f| relative(&root, &slashed(f)).to_string())
        .collect();
    let index = VaultIndex::from(rel);
    let absolute = |rel: &str| format!("{root}/{rel}");
    asked
        .iter()
        .map(|link| {
            let from_slashed = slashed(&link.from);
            let from = relative(&root, &from_slashed);
            let note = slashed(link.note.trim());
            // The document itself: `[[#heading]]`.
            if note.is_empty() {
                return Some(LinkTarget {
                    path: absolute(from),
                    exists: true,
                });
            }
            let found = match note.strip_prefix('/') {
                Some(from_root) => pick_from_index(&index, from_root, false, "", LinkKind::Note),
                None => pick_from_index(&index, &note, link.wiki, from, LinkKind::Note),
            };
            if let Some(found) = found {
                return Some(LinkTarget {
                    path: absolute(found),
                    exists: true,
                });
            }
            // Made where a click makes it, in its first spelling.
            let name = super::file_names(&note, LinkKind::Note)
                .into_iter()
                .next()?;
            let from_root = note.starts_with('/')
                || (link.wiki && note.contains('/') && !note.starts_with('.'));
            let dir = if from_root { "" } else { folder_of(from) };
            join_rel(dir, &name).map(|rel| LinkTarget {
                path: absolute(&rel),
                exists: false,
            })
        })
        .collect()
}

/// `resolve_among` as a command: one call for every link a rename, the
/// metadata index or a list of new links asks about.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn resolve_links_among(
    root: String,
    files: Vec<String>,
    asked: Vec<LinkAsked>,
) -> Result<Vec<Option<LinkTarget>>, String> {
    tauri::async_runtime::spawn_blocking(move || resolve_among(&root, &files, &asked))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ask(note: &str, wiki: bool, from: &str) -> LinkAsked {
        LinkAsked {
            note: note.into(),
            wiki,
            from: from.into(),
        }
    }

    fn files(rel: &[&str]) -> Vec<String> {
        rel.iter().map(|r| format!("/v/{r}")).collect()
    }

    #[test]
    fn links_lead_among_the_files_given_by_the_same_rules_as_a_click() {
        let files = files(&["Note.md", "a/Note.md", "a/Other.md", "b/Guide.md"]);
        let found = resolve_among(
            "/v",
            &files,
            &[
                ask("Note", true, "/v/a/Other.md"),
                ask("Note", true, "/v/b/Guide.md"),
                ask("/a/Note.md", false, "/v/b/Guide.md"),
                ask("", true, "/v/b/Guide.md"),
            ],
        );
        let paths: Vec<_> = found
            .iter()
            .map(|t| t.as_ref().unwrap().path.as_str())
            .collect();
        assert_eq!(
            paths,
            [
                "/v/a/Note.md",
                "/v/Note.md",
                "/v/a/Note.md",
                "/v/b/Guide.md"
            ]
        );
    }

    #[test]
    fn a_link_to_nothing_is_placed_where_following_it_makes_it() {
        let files = files(&["a/Other.md"]);
        let found = resolve_among(
            "/v",
            &files,
            &[
                ask("New", true, "/v/a/Other.md"),
                ask("x/New", true, "/v/a/Other.md"),
                ask("../../out", false, "/v/a/Other.md"),
            ],
        );
        assert_eq!(
            found[0],
            Some(LinkTarget {
                path: "/v/a/New.md".into(),
                exists: false
            })
        );
        assert_eq!(found[1].as_ref().unwrap().path, "/v/x/New.md");
        assert_eq!(found[2], None, "above the root");
    }

    #[test]
    fn windows_paths_are_compared_with_slashes() {
        let files = vec![r"C:\v\a\Note.md".to_string()];
        let found = resolve_among(r"C:\v", &files, &[ask("Note", true, r"C:\v\b.md")]);
        assert_eq!(found[0].as_ref().unwrap().path, "C:/v/a/Note.md");
    }
}
