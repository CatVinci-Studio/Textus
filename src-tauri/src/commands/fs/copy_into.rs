//! The window's calls into `files::fs::copy_into`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::fs::copy_into::*;

/// The file tree's copy (a paste, Duplicate, a drag with ⌥ or Ctrl): the
/// file or folder `path` copied into the folder `into`, named as `naming`
/// says. Returns the copy's path in `into`'s spelling. Its TypeScript side
/// is `fs.copyEntry` in src/platform/ipc-files.ts.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn tree_copy_entry(
    path: String,
    into: String,
    naming: CopyNaming,
) -> Result<String, String> {
    files::fs::copy_into::tree_copy_entry(path, into, naming).await
}
