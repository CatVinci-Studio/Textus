//! The window's call into `files::linked_file`.

/// A local file a document links to, opened in the app the system picks for
/// it, after the user agreed in the editor; one the system would run is only
/// shown in its folder.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_linked_file(path: String) -> Result<(), String> {
    files::linked_file::open(&path)
}
