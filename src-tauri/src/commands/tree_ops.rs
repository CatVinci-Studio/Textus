//! New document, new folder, move, rename and trash for the sidebar's file
//! tree. Nothing here overwrites: a taken name is refused. What the user
//! removes goes to the Trash; a phone has none, so there a document the user
//! confirmed is deleted, and a folder never.

use std::path::{Path, PathBuf};
use tokio::fs;

/// A new document's file name: what was typed, with `.md` added unless it
/// already names a Markdown file.
pub(super) fn document_name(name: &str) -> String {
    if crate::extract::is_markdown(Path::new(name)) {
        name.to_string()
    } else {
        format!("{name}.md")
    }
}

/// Whether `name` ends in a file type (`.txt`, `.md`): letters after its
/// last dot, not a date's or a version's digits (`Meeting 11.11`).
fn names_a_type(name: &str) -> bool {
    Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| {
            e.len() <= 8
                && e.chars().all(|c| c.is_ascii_alphanumeric())
                && e.chars().any(|c| c.is_ascii_alphabetic())
        })
}

pub(super) async fn existing_dir(dir: &str) -> Result<PathBuf, String> {
    let dir = PathBuf::from(dir);
    if !fs::metadata(&dir)
        .await
        .map_err(|e| e.to_string())?
        .is_dir()
    {
        return Err(crate::errors::error("notFolder"));
    }
    Ok(dir)
}

/// Where `path` lands when moved into `into` (named `name`, else its own
/// name), or why it can't: where it already is, or into itself or below.
fn move_target(path: &Path, into: &Path, name: Option<&str>) -> Result<PathBuf, String> {
    let own = path.file_name().ok_or("No file name")?;
    let to = match name {
        Some(name) => into.join(crate::ids::typed_name(name)?),
        None => into.join(own),
    };
    if to == path || (name.is_none() && path.parent() == Some(into)) {
        return Err(crate::errors::error("alreadyThere"));
    }
    if into.starts_with(path) {
        return Err(crate::errors::error("moveIntoItself"));
    }
    Ok(to)
}

/// `path` with its folder made canonical but not itself: a link is moved
/// or trashed as the link, never as the file it points to.
fn itself(path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    let name = path.file_name().ok_or("No name")?;
    let parent = path.parent().ok_or("No folder")?;
    let parent = if parent.as_os_str().is_empty() {
        std::path::Path::new(".")
    } else {
        parent
    };
    let folder = parent.canonicalize().map_err(|e| e.to_string())?;
    let me = folder.join(name);
    std::fs::symlink_metadata(&me).map_err(|e| e.to_string())?;
    Ok(me)
}

/// What a window did to the folder, for the other windows: their trees
/// read the folders again and their tabs follow a move.
/// Its TypeScript side is `EntriesChanged` in src/shell/useEntriesFromOtherWindows.ts.
#[derive(Clone, Default, serde::Serialize)]
struct EntriesChanged {
    from: String,
    moved: Option<(String, String)>,
    trashed: Option<String>,
    /// Put back from the Trash, or copied.
    made: Option<String>,
}

fn tell_windows(window: &tauri::WebviewWindow, change: EntriesChanged) {
    crate::settings::emit_to_all(
        tauri::Manager::app_handle(window),
        "entries-changed",
        EntriesChanged {
            from: window.label().to_string(),
            ..change
        },
    );
}

/// Moves a file or folder into the folder `into`, under its own name or
/// `name` exactly as given (an undo putting it back as it was). With
/// `keep_both`, a name taken there is numbered (`plan 2.md`), as a file
/// manager keeps both; else it is refused. Returns its new path.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn tree_move_entry(
    window: tauri::WebviewWindow,
    path: String,
    into: String,
    name: Option<String>,
    keep_both: bool,
) -> Result<String, String> {
    let to = move_entry(path.clone(), into, name, keep_both).await?;
    tell_windows(
        &window,
        EntriesChanged {
            moved: Some((path, to.clone())),
            ..Default::default()
        },
    );
    Ok(to)
}

async fn move_entry(
    path: String,
    into: String,
    name: Option<String>,
    keep_both: bool,
) -> Result<String, String> {
    let from = itself(&path)?;
    let given = into;
    let into = existing_dir(&given)
        .await?
        .canonicalize()
        .map_err(|e| e.to_string())?;
    let mut to = move_target(&from, &into, name.as_deref())?;
    let case_only = crate::atomic::respelled(&from, &to);
    // A link to nothing is taken too, though `exists` doesn't see it.
    if !case_only && fs::symlink_metadata(&to).await.is_ok() {
        if !keep_both {
            return Err(crate::errors::error("exists"));
        }
        let style = crate::ids::Numbered::for_entry(from.is_dir());
        let taken = to.file_name().ok_or("No file name")?.to_string_lossy();
        to = into.join(crate::ids::free_name(&into, &taken, style));
    }
    let (a, b) = (from.clone(), to.clone());
    tokio::task::spawn_blocking(move || crate::atomic::move_entry(&a, &b))
        .await
        .map_err(|e| e.to_string())?
        .map_err(crate::errors::exists_or)?;
    // In the window's spelling of the folder, not the canonical one (on
    // Windows `\\?\C:\…`), so its tabs and links still match.
    Ok(spelled_as(&given, &to))
}

/// `to` (a canonical path) under the folder as the caller wrote it.
fn spelled_as(given_dir: &str, to: &Path) -> String {
    match to.file_name() {
        Some(name) => Path::new(given_dir)
            .join(name)
            .to_string_lossy()
            .to_string(),
        None => to.to_string_lossy().to_string(),
    }
}

/// Gives a file or folder a new name in its folder. A document renamed without
/// an extension gets `.md`; a folder takes the name as typed. Returns its new path.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn tree_rename_entry(
    window: tauri::WebviewWindow,
    path: String,
    name: String,
) -> Result<String, String> {
    let to = rename_entry(path.clone(), name).await?;
    if to != path {
        tell_windows(
            &window,
            EntriesChanged {
                moved: Some((path, to.clone())),
                ..Default::default()
            },
        );
    }
    Ok(to)
}

async fn rename_entry(path: String, name: String) -> Result<String, String> {
    let from = PathBuf::from(&path);
    let is_dir = fs::metadata(&from)
        .await
        .map_err(|e| e.to_string())?
        .is_dir();
    let name = crate::ids::typed_name(&name)?;
    let was_doc = !is_dir && document_name(&path) == path;
    let name = if was_doc && !names_a_type(name) {
        document_name(name)
    } else {
        name.to_string()
    };
    let parent = from.parent().ok_or("No folder")?;
    let to = parent.join(&name);
    if to == from {
        return Ok(path);
    }
    // Never over what is there, however late it came; a change of case
    // only (notes.md -> Notes.md), or of Unicode form, is the file's own name.
    let (a, b) = (from.clone(), to.clone());
    tokio::task::spawn_blocking(move || crate::atomic::rename_or_respell(&a, &b))
        .await
        .map_err(|e| e.to_string())?
        .map_err(crate::errors::exists_or)?;
    Ok(to.to_string_lossy().to_string())
}

/// What `tree_trash_entries` did: where the Trash keeps each entry that went
/// (None where the system doesn't say), and why the next one didn't go.
/// Shape shared with `fs.trashEntries` in src/platform/ipc-files.ts.
#[derive(serde::Serialize, Debug, Default)]
#[cfg_attr(test, derive(specta::Type))]
pub struct Trashing {
    places: Vec<Option<String>>,
    error: Option<String>,
}

/// Moves files and folders to the system's Trash (Recycle Bin) in turn, up
/// to one that can't go, never deleting them, and refuses the folder the
/// tree is showing. Says where the Trash keeps each, for `tree_put_back`,
/// when the system says. A phone has no Trash: there a document is
/// deleted, a folder never. `for_good`: deleted instead, inside `root`
/// only - asked for after a drive with no Trash refused (`noTrash`).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn tree_trash_entries(
    window: tauri::WebviewWindow,
    paths: Vec<String>,
    root: String,
    for_good: bool,
) -> Result<Trashing, String> {
    let targets = paths.iter().map(|p| itself(p)).collect::<Vec<_>>();
    let trashing =
        tauri::async_runtime::spawn_blocking(move || trash_entries(targets, &root, for_good))
            .await
            .map_err(|e| e.to_string())?;
    for path in &paths[..trashing.places.len()] {
        tell_windows(
            &window,
            EntriesChanged {
                trashed: Some(path.clone()),
                ..Default::default()
            },
        );
    }
    Ok(trashing)
}

/// `tree_trash_entries` off the async runtime: `targets` as `itself` found
/// them, up to the first that wasn't there.
fn trash_entries(targets: Vec<Result<PathBuf, String>>, root: &str, for_good: bool) -> Trashing {
    let found = targets.iter().take_while(|t| t.is_ok()).count();
    let missing = targets.get(found).and_then(|t| t.clone().err());
    let targets: Vec<PathBuf> = targets.into_iter().take(found).flatten().collect();
    let root = Path::new(root);
    #[cfg(desktop)]
    let may = |target: &Path| crate::atomic::may_trash(target, Some(root));
    #[cfg(desktop)]
    let (places, error) = if for_good {
        super::trash_place::delete_for_good(&targets, root, may)
    } else {
        super::trash_place::trash_keeping_places(&targets, may)
    };
    #[cfg(mobile)]
    let _ = for_good;
    #[cfg(mobile)]
    let (places, error) = {
        let mut places = Vec::new();
        let mut error = None;
        for target in &targets {
            match delete_document(target, root) {
                Ok(()) => places.push(None),
                Err(e) => {
                    error = Some(e);
                    break;
                }
            }
        }
        (places, error)
    };
    Trashing {
        error: error.or(missing),
        places,
    }
}

/// What `tree_trash_entries` sent to the Trash (kept at `place`) put back at
/// `path`, never over anything there.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn tree_put_back(
    window: tauri::WebviewWindow,
    place: String,
    path: String,
) -> Result<(), String> {
    let to = PathBuf::from(&path);
    tauri::async_runtime::spawn_blocking(move || super::trash_place::put_back(&place, &to))
        .await
        .map_err(|e| e.to_string())??;
    tell_windows(
        &window,
        EntriesChanged {
            made: Some(path),
            ..Default::default()
        },
    );
    Ok(())
}

/// A phone's delete: one file in the folder, never a folder.
#[cfg(any(mobile, test))]
fn delete_document(target: &Path, root: &Path) -> Result<(), String> {
    let root = root.canonicalize().map_err(|e| e.to_string())?;
    if !target.starts_with(&root) || target == root {
        return Err(crate::errors::error("outsideDocuments"));
    }
    if std::fs::symlink_metadata(target)
        .map_err(|e| e.to_string())?
        .is_dir()
    {
        return Err(crate::errors::error("notDocument"));
    }
    std::fs::remove_file(target).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::super::tree_create::{tree_create_document, tree_create_folder};
    use super::*;

    #[test]
    fn a_phone_deletes_a_document_in_the_folder_never_a_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let doc = root.join("a.md");
        std::fs::write(&doc, "x").unwrap();
        std::fs::create_dir(root.join("sub")).unwrap();
        assert!(delete_document(&root.join("sub"), &root).is_err());
        assert!(delete_document(&root, &root).is_err());
        let outside = tempfile::tempdir().unwrap();
        let other = outside.path().canonicalize().unwrap().join("b.md");
        std::fs::write(&other, "y").unwrap();
        assert!(delete_document(&other, &root).is_err());
        delete_document(&doc, &root).unwrap();
        assert!(!doc.exists() && root.join("sub").is_dir() && other.exists());
    }

    #[test]
    fn documents_get_md() {
        assert_eq!(document_name("Notes"), "Notes.md");
        assert_eq!(document_name("Notes.MD"), "Notes.MD");
        assert_eq!(document_name("a.markdown"), "a.markdown");
        assert_eq!(document_name("v1.2"), "v1.2.md");
    }

    #[test]
    fn a_move_never_lands_in_itself_or_in_place() {
        let a = Path::new("/w/a");
        assert_eq!(
            move_target(a, Path::new("/w/b"), None).unwrap(),
            Path::new("/w/b/a")
        );
        assert!(move_target(a, Path::new("/w"), None).is_err());
        assert!(move_target(a, Path::new("/w/a"), None).is_err());
        assert!(move_target(a, Path::new("/w/a/sub"), None).is_err());
        // "/w/ab" is not inside "/w/a".
        assert!(move_target(a, Path::new("/w/ab"), None).is_ok());
        // Named, it may stay in its folder: a rename taken back.
        assert_eq!(
            move_target(a, Path::new("/w"), Some("b")).unwrap(),
            Path::new("/w/b")
        );
        assert!(move_target(a, Path::new("/w"), Some("a")).is_err());
        assert!(move_target(a, Path::new("/w/b"), Some("../x")).is_err());
    }

    #[tokio::test]
    async fn create_and_move_refuse_to_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        let doc = tree_create_document(root.clone(), "Notes".into())
            .await
            .unwrap()
            .path;
        assert!(doc.ends_with("Notes.md"));
        assert!(tree_create_document(root.clone(), "Notes".into())
            .await
            .is_err());
        let sub = tree_create_folder(root.clone(), "Sub".into())
            .await
            .unwrap()
            .path;
        assert!(tree_create_folder(root.clone(), "Sub".into())
            .await
            .is_err());
        let moved = move_entry(doc.clone(), sub.clone(), None, false)
            .await
            .unwrap();
        // In the folder's spelling as given (a temp dir is a symlink on macOS).
        assert_eq!(Path::new(&moved), Path::new(&sub).join("Notes.md"));
        // A second Notes.md at the top can't be moved onto the first.
        let again = tree_create_document(root.clone(), "Notes".into())
            .await
            .unwrap()
            .path;
        assert!(move_entry(again.clone(), sub.clone(), None, false)
            .await
            .is_err());
        // Kept both: numbered beside it.
        let both = move_entry(again, sub.clone(), None, true).await.unwrap();
        assert_eq!(Path::new(&both), Path::new(&sub).join("Notes 2.md"));
        assert!(move_entry(sub.clone(), sub, None, false).await.is_err());
    }

    #[tokio::test]
    async fn rename_keeps_documents_documents_and_never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        let doc = tree_create_document(root.clone(), "Draft".into())
            .await
            .unwrap()
            .path;
        let renamed = rename_entry(doc, "Chapter 1".into()).await.unwrap();
        assert!(renamed.ends_with("Chapter 1.md"));
        // A dot in a date or a version isn't a file type.
        let dated = rename_entry(renamed, "Meeting 11.11".into()).await.unwrap();
        assert!(dated.ends_with("Meeting 11.11.md"));
        rename_entry(dated, "Chapter 1".into()).await.unwrap();
        let other = tree_create_document(root.clone(), "Other".into())
            .await
            .unwrap()
            .path;
        assert!(rename_entry(other.clone(), "Chapter 1".into())
            .await
            .is_err());
        assert!(rename_entry(other.clone(), "../out".into()).await.is_err());
        let as_text = rename_entry(other, "notes.txt".into()).await.unwrap();
        assert!(as_text.ends_with("notes.txt"));
        let sub = tree_create_folder(root.clone(), "Sub".into())
            .await
            .unwrap()
            .path;
        let folder = rename_entry(sub, "Part One".into()).await.unwrap();
        assert!(folder.ends_with("Part One"));
        // The folder the tree shows never goes.
        let shown = trash_entries(vec![itself(&root)], &root, false);
        assert!(shown.places.is_empty() && shown.error.is_some());
        // Nor deleted for good; a folder in it is, with what it holds.
        let shown = trash_entries(vec![itself(&root)], &root, true);
        assert!(shown.places.is_empty() && shown.error.is_some());
        std::fs::write(Path::new(&folder).join("in.md"), "x").unwrap();
        let gone = trash_entries(vec![itself(&folder)], &root, true);
        assert_eq!(gone.places, vec![None]);
        assert!(gone.error.is_none() && !Path::new(&folder).exists());
    }

    /// A link to nothing at the new name is there: `exists`, kept.
    #[cfg(unix)]
    #[tokio::test]
    async fn a_rename_never_goes_over_a_dangling_link() {
        let dir = tempfile::tempdir().unwrap();
        let (doc, link) = (dir.path().join("a.md"), dir.path().join("b.md"));
        std::fs::write(&doc, "a").unwrap();
        std::os::unix::fs::symlink("nowhere.md", &link).unwrap();
        let err = rename_entry(doc.to_string_lossy().into(), "b".into()).await;
        assert!(crate::errors::is(&err.unwrap_err(), "exists"));
        assert!(std::fs::symlink_metadata(&link).unwrap().is_symlink() && doc.exists());
    }

    /// macOS keeps a name as it was typed (café in decomposed form, as a
    /// Mac keyboard or a zip writes it) but finds it in either form: the
    /// other spelling, with a capital, is the same file, not a taken name.
    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn a_rename_to_another_spelling_of_the_same_name_is_not_refused() {
        let dir = tempfile::tempdir().unwrap();
        let nfd = dir.path().join("cafe\u{301}.md");
        std::fs::write(&nfd, "x").unwrap();
        let to = rename_entry(nfd.to_string_lossy().into(), "Caf\u{e9}".into())
            .await
            .unwrap();
        assert!(to.ends_with("Caf\u{e9}.md"));
        // Another file in the way still is.
        std::fs::write(dir.path().join("other.md"), "y").unwrap();
        assert!(rename_entry(to, "other".into()).await.is_err());
    }
}
