//! The window's calls into `files::tree_ops`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::tree_ops::*;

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
use std::path::PathBuf;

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
