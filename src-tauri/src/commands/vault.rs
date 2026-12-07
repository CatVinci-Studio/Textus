//! Finds the file an Obsidian image embed (`![[name.png]]`), a wikilink
//! (`[[Note]]`) or a Markdown link to a note points at, inside the vault (the
//! folder holding `.obsidian/`, else the folder open in the window when the
//! document is in it, else the document's own folder). A wikilink with a
//! folder is from the vault root. The one resolver of links: the window
//! asks it (`among.rs` for a list of files it gives); `vault/link-cases.json`
//! holds its rules.

use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

pub(crate) mod among;
mod cache;
mod lookup;
use crate::walk::Limits;
pub(crate) use cache::cached_index;
use cache::index_cut;
pub(crate) use cache::{
    forget_all as forget_all_indexes, forget_outside as forget_indexes_outside,
    forget_under as forget_index_under,
};
#[cfg(test)]
use cache::{touch_cached, CachedIndex};
use lookup::VaultIndex;

/// Image types a vault embed shows: the frontend's one list.
static IMAGE_TYPES: std::sync::LazyLock<serde_json::Map<String, serde_json::Value>> =
    std::sync::LazyLock::new(|| {
        serde_json::from_str(include_str!("../../../src/platform/utils/image-types.json"))
            .expect("image-types.json")
    });

/// The walk that indexes a vault stops where every walk does, holding twice
/// the files: a link may name any file of a large vault, and a "vault" that
/// is really a home folder must not stall the editor. Its own level-by-level
/// walk has no clock.
const VAULT_LIMITS: Limits = Limits {
    files: 100_000,
    ..crate::walk::LIMITS
};

/// The folder a document's links are resolved in: the nearest app that
/// links notes by name (an Obsidian vault, a Logseq graph...), else `folder`
/// (the one open in the window) when the document is inside it, else the
/// document's own folder.
fn vault_root(doc_path: &Path, folder: Option<&Path>) -> Option<PathBuf> {
    let doc_dir = doc_path.parent()?;
    if let Some(root) = crate::conventions::of_folder(doc_dir).notes_root() {
        return Some(root);
    }
    if let Some(folder) = folder.filter(|f| doc_dir.starts_with(f)) {
        return Some(folder.to_path_buf());
    }
    Some(doc_dir.to_path_buf())
}

fn is_image(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| IMAGE_TYPES.contains_key(&e.to_ascii_lowercase()))
}

fn is_note(path: &Path) -> bool {
    crate::extract::is_markdown(path)
}

/// What a link may name: a picture for an embed, a note for a wikilink.
#[derive(Clone, Copy)]
enum LinkKind {
    Image,
    Note,
}

/// `base` joined with a link's relative path, `.` and `..` folded by hand (the
/// file may not exist). None when absolute or above `root`.
fn join_within(root: &Path, base: &Path, link: &str) -> Option<PathBuf> {
    let link = Path::new(link);
    let mut out = base.to_path_buf();
    for component in link.components() {
        match component {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    return None;
                }
            }
            Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    out.starts_with(root).then_some(out)
}

/// The vault's files, relative to its root with `/`. Hidden folders and
/// those no walk enters are skipped; symlinks are not followed.
#[cfg(test)]
fn index_vault(root: &Path) -> Vec<String> {
    index_vault_within(root, VAULT_LIMITS.files, VAULT_LIMITS.entries).0
}

/// Folders read at once by the walk: a network drive answers several in
/// flight far sooner than one after another, and on a local disk it is no
/// slower.
const READS_AT_ONCE: usize = 16;

/// One folder's entries the walk keeps: its subfolders, and its files
/// relative to `root`; the count of entries looked at.
fn read_vault_dir(root: &Path, dir: &Path) -> (Vec<PathBuf>, Vec<String>, usize) {
    let (mut dirs, mut files, mut seen) = (Vec::new(), Vec::new(), 0);
    let Ok(entries) = crate::walk::io::read_dir(dir) else {
        return (dirs, files, seen);
    };
    for entry in entries.flatten() {
        seen += 1;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.') {
            continue;
        }
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if kind.is_dir() {
            if !crate::walk::skipped_dir(&name) {
                dirs.push(path);
            }
        } else if kind.is_file() {
            if let Ok(rel) = path.strip_prefix(root) {
                files.push(rel.to_string_lossy().replace('\\', "/"));
            }
        }
    }
    (dirs, files, seen)
}

/// The files, and whether the walk stopped at a limit before the vault's end.
/// Level by level, each level's folders read several at once; the order of
/// the files doesn't matter, as a link picks among them by its own measure.
fn index_vault_within(root: &Path, max_files: usize, max_entries: usize) -> (Vec<String>, bool) {
    let mut found = Vec::new();
    let mut visited = 0usize;
    let mut level = vec![root.to_path_buf()];
    for depth in 0..VAULT_LIMITS.depth {
        if level.is_empty() {
            break;
        }
        let chunk = level.len().div_ceil(READS_AT_ONCE);
        let read: Vec<(Vec<PathBuf>, Vec<String>, usize)> = std::thread::scope(|scope| {
            let parts: Vec<_> = level
                .chunks(chunk)
                .map(|part| {
                    scope.spawn(move || {
                        part.iter()
                            .map(|dir| read_vault_dir(root, dir))
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            parts
                .into_iter()
                .flat_map(|part| part.join().unwrap_or_default())
                .collect()
        });
        let mut next = Vec::new();
        for (dirs, files, seen) in read {
            visited += seen;
            found.extend(files);
            if visited > max_entries || found.len() >= max_files {
                found.truncate(max_files);
                return (found, true);
            }
            if depth + 1 < VAULT_LIMITS.depth {
                next.extend(dirs);
            }
        }
        level = next;
    }
    (found, false)
}

/// Folder steps between two vault-relative folders: up from `from` to their
/// common ancestor, then down to `to`. "Closest" for Obsidian's tie-break.
fn folder_distance(from: &[&str], to: &[&str]) -> usize {
    let common = from.iter().zip(to).take_while(|(a, b)| a == b).count();
    (from.len() - common) + (to.len() - common)
}

/// The file names a link may mean, in the order tried: a note in each of
/// its spellings, `.md` first (`[[Note v1.2]]` is `Note v1.2.md`), then a
/// plugin's document types, then the name as written. `noteFileNames` in
/// `src/platform/utils/note-link.ts` tries the same.
fn file_names(link: &str, kind: LinkKind) -> Vec<String> {
    match kind {
        LinkKind::Note if !is_note(Path::new(link)) => {
            let plugins = crate::plugins::document_types::plugin_document_extensions();
            crate::extract::MARKDOWN_EXTENSIONS
                .iter()
                .map(|ext| ext.to_string())
                .chain(plugins)
                .map(|ext| format!("{link}.{ext}"))
                .chain(std::iter::once(link.to_string()))
                .collect()
        }
        _ => vec![link.to_string()],
    }
}

/// `link` from the vault-relative folder `dir`, `.` and `..` folded; None
/// above the root.
fn join_rel(dir: &str, link: &str) -> Option<String> {
    let mut parts: Vec<&str> = dir.split('/').filter(|p| !p.is_empty()).collect();
    for part in link.split(['/', '\\']) {
        match part {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            _ => parts.push(part),
        }
    }
    Some(parts.join("/"))
}

fn folder_of(rel: &str) -> &str {
    rel.rfind('/').map_or("", |i| &rel[..i])
}

fn folders(rel: &str) -> Vec<&str> {
    rel.split('/').filter(|s| !s.is_empty()).collect()
}

/// The indexed file at `rel` in any of its spellings, without case.
fn direct(index: &VaultIndex, rel: Option<String>, kind: LinkKind) -> Option<&str> {
    let rel = rel?;
    file_names(&rel, kind)
        .iter()
        .find_map(|name| index.at_path(&name.to_lowercase()))
}

/// A name, or a path's tail, compared without case as Obsidian does. Ties go
/// to the nearest, then shortest, then alphabetical path.
fn by_name<'a>(
    index: &'a VaultIndex,
    link: &str,
    from_dir: &str,
    kind: LinkKind,
) -> Option<&'a str> {
    let names = file_names(link, kind);
    // A note's spellings (.md, .markdown) compete as one; a name as written is
    // only tried after them.
    let groups: Vec<&[String]> = if names.len() > 1 {
        vec![&names[..names.len() - 1], &names[names.len() - 1..]]
    } else {
        vec![&names[..]]
    };
    groups.into_iter().find_map(|group| {
        let wanted: Vec<String> = group
            .iter()
            .map(|name| name.trim_start_matches("./").to_lowercase())
            .collect();
        wanted
            .iter()
            .flat_map(|lower| index.ending_with(lower))
            .min_by_key(|rel| {
                (
                    folder_distance(&folders(from_dir), &folders(folder_of(rel))),
                    rel.encode_utf16().count(),
                    *rel,
                )
            })
    })
}

/// Picks the indexed file `link` means from the vault-relative file `from`.
fn pick_from_index<'a>(
    index: &'a VaultIndex,
    link: &str,
    wiki: bool,
    from: &str,
    kind: LinkKind,
) -> Option<&'a str> {
    let link = link.replace('\\', "/");
    let from_dir = folder_of(from);
    let relative = link.starts_with("./") || link.starts_with("../");
    if !wiki || relative {
        let found = direct(index, join_rel(from_dir, &link), kind);
        if found.is_some() || relative || link.contains('/') {
            return found;
        }
        return by_name(index, &link, from_dir, kind);
    }
    if link.contains('/') {
        return direct(index, join_rel("", &link), kind)
            .or_else(|| direct(index, join_rel(from_dir, &link), kind))
            .or_else(|| by_name(index, &link, from_dir, kind));
    }
    by_name(index, &link, from_dir, kind)
}

/// The file of `kind` that `link` names for the document, if it is inside the
/// vault, looked up in `index` (kept until the disk hub says an entry
/// changed). A link from `/` is read from the project's root (`link_root`).
fn resolve_with(
    doc_path: &Path,
    folder: Option<&Path>,
    link: &str,
    kind: LinkKind,
    wiki: bool,
    index: &mut dyn FnMut(&Path) -> Arc<VaultIndex>,
) -> Option<PathBuf> {
    let link = link.trim();
    if link.is_empty() || (Path::new(link).is_absolute() && !link.starts_with('/')) {
        return None;
    }
    let fits = |path: &Path| match kind {
        LinkKind::Image => is_image(path),
        LinkKind::Note => true,
    };
    if let Some(from_root) = link.strip_prefix('/') {
        let root = super::link_root::link_root(doc_path, folder)?;
        return file_names(from_root, kind)
            .iter()
            .filter_map(|name| join_within(&root, &root, name))
            .find(|p| p.is_file() && fits(p));
    }
    let root = vault_root(doc_path, folder)?;
    let inside = |path: PathBuf| -> Option<PathBuf> {
        // A symlink inside the vault can still point out of it.
        let real = path.canonicalize().ok()?;
        let real_root = root.canonicalize().ok()?;
        (real.starts_with(&real_root) && real.is_file() && fits(&path)).then_some(path)
    };
    let from = doc_path
        .strip_prefix(&root)
        .ok()?
        .to_string_lossy()
        .replace('\\', "/");
    let files = index(&root);
    let rel = pick_from_index(&files, link, wiki, &from, kind)?;
    join_within(&root, &root, rel).and_then(inside)
}

/// Where an Obsidian image embed's file is, as an absolute path for the asset
/// protocol; None when it isn't an image or isn't in the vault.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn resolve_vault_image(
    doc_path: String,
    link: String,
    folder: Option<String>,
) -> Result<Option<String>, String> {
    super::fs::require_non_empty(&doc_path)?;
    tauri::async_runtime::spawn_blocking(move || {
        resolve_with(
            Path::new(&doc_path),
            folder.as_deref().map(Path::new),
            &link,
            LinkKind::Image,
            true,
            &mut cached_index,
        )
        .map(|p| p.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())
}

/// Where a link to a note leads: the file, or for one that doesn't exist,
/// where following it creates it. Shared with `NoteLinkTarget` in
/// `src/platform/ipc-files.ts`.
#[derive(serde::Serialize)]
#[cfg_attr(test, derive(specta::Type))]
pub struct NoteLinkTarget {
    path: String,
    exists: bool,
}

/// Where a new note `link` names goes: a wikilink with a folder from the vault
/// root, a bare name where the vault puts new notes (Obsidian's
/// `newFileLocation`), a Markdown link beside the document.
fn new_note_path(
    doc_path: &Path,
    folder: Option<&Path>,
    link: &str,
    wiki: bool,
) -> Option<PathBuf> {
    let root = vault_root(doc_path, folder)?;
    let doc_dir = doc_path.parent()?;
    let name = file_names(link.trim(), LinkKind::Note).into_iter().next()?;
    let relative = name.starts_with("./") || name.starts_with("../");
    let base = if !wiki || relative {
        doc_dir.to_path_buf()
    } else if name.contains('/') {
        root.clone()
    } else {
        new_note_folder(&root).unwrap_or_else(|| doc_dir.to_path_buf())
    };
    join_within(&root, &base, &name)
}

/// The folder new notes go in, as the folder's conventions say (Textus's
/// own, else the app's detected - Obsidian's `newFileLocation`); None for
/// "beside the current note".
fn new_note_folder(root: &Path) -> Option<PathBuf> {
    let found = crate::conventions::of_folder(root);
    let setting = found
        .new_notes
        .or_else(|| found.detected.and_then(|d| d.new_notes))?;
    match setting.value.as_str() {
        "./" => None,
        "/" | "" => Some(root.to_path_buf()),
        sub => join_within(root, root, sub.trim_start_matches('/')),
    }
}

/// Where `link` leads from the document: its file, or for a note that isn't
/// there, where following it creates it.
fn note_link_target(
    doc: &Path,
    folder: Option<&Path>,
    link: &str,
    wiki: bool,
) -> Option<NoteLinkTarget> {
    if let Some(found) = resolve_with(doc, folder, link, LinkKind::Note, wiki, &mut cached_index) {
        return Some(NoteLinkTarget {
            path: found.to_string_lossy().to_string(),
            exists: true,
        });
    }
    // The vault is larger than what was looked through: the note may
    // well be there, and making it here would make a second one.
    if vault_root(doc, folder).is_some_and(|root| index_cut(&root)) {
        return None;
    }
    new_note_path(doc, folder, link, wiki).map(|p| NoteLinkTarget {
        path: p.to_string_lossy().to_string(),
        exists: false,
    })
}

/// The file a wikilink's or a Markdown link's note part names, as an absolute
/// path; for one that isn't there, where following it creates it.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn resolve_note_link(
    doc_path: String,
    link: String,
    folder: Option<String>,
    wiki: bool,
) -> Result<Option<NoteLinkTarget>, String> {
    super::fs::require_non_empty(&doc_path)?;
    tauri::async_runtime::spawn_blocking(move || {
        note_link_target(
            Path::new(&doc_path),
            folder.as_deref().map(Path::new),
            &link,
            wiki,
        )
    })
    .await
    .map_err(|e| e.to_string())
}

/// `resolve_note_link` for each of `links`, in one call: a note's
/// wikilinks, thousands of them, asked one by one cost a round trip each.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn resolve_note_links(
    doc_path: String,
    links: Vec<String>,
    folder: Option<String>,
    wiki: bool,
) -> Result<Vec<Option<NoteLinkTarget>>, String> {
    super::fs::require_non_empty(&doc_path)?;
    tauri::async_runtime::spawn_blocking(move || {
        let doc = Path::new(&doc_path);
        let folder = folder.as_deref().map(Path::new);
        links
            .iter()
            .map(|link| note_link_target(doc, folder, link, wiki))
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests;
