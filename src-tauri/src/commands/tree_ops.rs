//! The window's calls into `files::tree_ops`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::tree_ops::*;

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
    told::move_told(window.label(), path, into, name, keep_both).await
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
    told::rename_told(window.label(), path, name).await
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
    told::trash_told(window.label(), paths, root, for_good).await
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
    told::put_back_told(window.label(), place, path).await
}
