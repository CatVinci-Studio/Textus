//! The tree's operations as a window asks for them: done, then every
//! window told what `from` did ("entries-changed").

use super::{itself, move_entry, rename_entry, trash_entries, EntriesChanged, Trashing};
use std::path::PathBuf;

fn tell_windows(from: &str, change: EntriesChanged) {
    crate::host::emit_windows(
        "entries-changed",
        EntriesChanged {
            from: from.to_string(),
            ..change
        },
    );
}

fn moved(from: &str, path: String, to: &str) {
    tell_windows(
        from,
        EntriesChanged {
            moved: Some((path, to.to_string())),
            ..Default::default()
        },
    );
}

/// `move_entry`, told. Returns its new path.
pub async fn move_told(
    from: &str,
    path: String,
    into: String,
    name: Option<String>,
    keep_both: bool,
) -> Result<String, String> {
    let to = move_entry(path.clone(), into, name, keep_both).await?;
    moved(from, path, &to);
    Ok(to)
}

/// `rename_entry`, told when the name changed. Returns its new path.
pub async fn rename_told(from: &str, path: String, name: String) -> Result<String, String> {
    let to = rename_entry(path.clone(), name).await?;
    if to != path {
        moved(from, path, &to);
    }
    Ok(to)
}

/// `trash_entries` off the async runtime, each entry that went told.
pub async fn trash_told(
    from: &str,
    paths: Vec<String>,
    root: String,
    for_good: bool,
) -> Result<Trashing, String> {
    let targets = paths.iter().map(|p| itself(p)).collect::<Vec<_>>();
    let trashing = crate::runtime::spawn_blocking(move || trash_entries(targets, &root, for_good))
        .await
        .map_err(|e| e.to_string())?;
    for path in &paths[..trashing.places.len()] {
        tell_windows(
            from,
            EntriesChanged {
                trashed: Some(path.clone()),
                ..Default::default()
            },
        );
    }
    Ok(trashing)
}

/// What the Trash keeps at `place` put back at `path`, never over anything
/// there, and told.
pub async fn put_back_told(from: &str, place: String, path: String) -> Result<(), String> {
    let to = PathBuf::from(&path);
    crate::runtime::spawn_blocking(move || crate::trash_place::put_back(&place, &to))
        .await
        .map_err(|e| e.to_string())??;
    tell_windows(
        from,
        EntriesChanged {
            made: Some(path),
            ..Default::default()
        },
    );
    Ok(())
}
