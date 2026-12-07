//! The window's calls into `files::fs`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod copy_into;
pub(crate) mod dropped;
pub(crate) mod listing;

pub(crate) mod drag_out;
mod secrets;
pub(crate) use files::fs::*;
pub(crate) use secrets::SECRET_FILES;

/// A request body's bytes: raw, or a base64 string where the IPC is JSON.
fn body_bytes(body: &tauri::ipc::InvokeBody) -> Result<Vec<u8>, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    match body {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.clone()),
        tauri::ipc::InvokeBody::Json(serde_json::Value::String(text)) => {
            STANDARD.decode(text).map_err(|e| e.to_string())
        }
        tauri::ipc::InvokeBody::Json(_) => Err("expected the picture's bytes".to_string()),
    }
}

/// Millisecond mtime of a file, or None if it doesn't exist; the frontend
/// compares it to detect external modifications.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn file_mtime_ms(path: String) -> Result<Option<f64>, String> {
    files::fs::file_mtime_ms(path).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn read_text_file(path: String) -> Result<String, String> {
    files::fs::read_text_file(path).await
}

/// Reads a file as base64, to inline a CSS theme's local `url(...)` assets: a
/// runtime `<style>` tag has no base to resolve relative paths against.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn read_binary_file_base64(path: String) -> Result<String, String> {
    files::fs::read_binary_file_base64(path).await
}

/// `save_pasted_image` of a picture file on disk (dropped or picked from a
/// file manager), copied there by the backend: its bytes never cross to the
/// webview and back as base64. Its TypeScript side is `fs.saveImageFile`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn save_image_file(
    doc_path: Option<String>,
    source: String,
    ext: String,
    folder: String,
    stem: Option<String>,
) -> Result<SavedImage, String> {
    files::fs::save_image_file(doc_path, source, ext, folder, stem).await
}

/// Brings a document's images into the image folder of the file it was just
/// saved as, rewriting each `src`: a draft's pasted images are moved, and on Save
/// As images relative to the old document are copied. Anything else is left alone.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn migrate_draft_images(
    doc_path: String,
    srcs: Vec<String>,
    folder: String,
    source_doc_path: Option<String>,
) -> Result<Vec<ImageMigration>, String> {
    files::fs::migrate_draft_images(doc_path, srcs, folder, source_doc_path).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn write_text_file(path: String, contents: String) -> Result<(), String> {
    files::fs::write_text_file(path, contents).await
}

/// Writes `contents` to a new file at `path`, never over one: a name taken,
/// even by a file that can't be read, is refused with `exists`. How an
/// untitled draft's autosave claims its name - a check and then a write
/// could replace a file the check couldn't see or another app made between.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn create_text_file(path: String, contents: String) -> Result<(), String> {
    files::fs::create_text_file(path, contents).await
}

/// A file's bytes, sent as base64: what a plugin's export format made, at
/// the place the user picked in the save dialog.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn write_base64_file(path: String, data: String) -> Result<(), String> {
    files::fs::write_base64_file(path, data).await
}

/// Moves a picture that an accepted AI picture replaced to the Trash, once the
/// user said so; never deletes it.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn move_picture_to_trash(doc_path: Option<String>, path: String) -> Result<(), String> {
    files::fs::move_picture_to_trash(doc_path, path).await
}

/// Opens a native file picker for the document to open: a Markdown file by
/// default, any file once the user switches the type.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_file_dialog(
    window: tauri::WebviewWindow,
    text_filter: Option<String>,
    word_filter: Option<String>,
    all_filter: Option<String>,
) -> Option<String> {
    let filters = open_document_filters(
        text_filter.as_deref().unwrap_or("Text files"),
        word_filter.as_deref().unwrap_or("Word documents"),
        all_filter.as_deref().unwrap_or("All files"),
    );
    let filters = filters
        .into_iter()
        .map(|(name, exts)| (name, exts.iter().map(|e| e.to_string()).collect()))
        .collect();
    crate::dialogs::pick_file(window, filters).await
}
/// Opens a native file picker for a CSS theme file.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_css_file_dialog(window: tauri::WebviewWindow) -> Option<String> {
    crate::dialogs::pick_file(window, one("CSS", "css")).await
}
/// Picks a settings file to import (Settings › General).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_settings_file_dialog(window: tauri::WebviewWindow) -> Option<String> {
    crate::dialogs::pick_file(window, one("JSON", "json")).await
}
/// Asks where to export the settings to, as `default_name`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn save_settings_file_dialog(
    window: tauri::WebviewWindow,
    default_name: String,
) -> Option<String> {
    crate::dialogs::save_file(window, default_name, None, ("JSON".into(), "json".into())).await
}
/// Opens a native file picker for one image, for a missing image's card. The
/// frontend names the filter and lists the image types.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_image_file_dialog(
    window: tauri::WebviewWindow,
    filter_name: String,
    extensions: Vec<String>,
) -> Option<String> {
    crate::dialogs::pick_file(window, vec![(filter_name, extensions)]).await
}
/// Opens a native "Save As" dialog for a never-saved document, in `default_dir`
/// when given (beside the Word file it came from).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn save_file_dialog(
    window: tauri::WebviewWindow,
    default_name: String,
    default_dir: Option<String>,
) -> Option<String> {
    let name = match default_name.trim() {
        "" => "Untitled.md".to_string(),
        name => name.to_string(),
    };
    crate::dialogs::save_file(window, name, default_dir, ("Markdown".into(), "md".into())).await
}
/// Persists an image pasted into the editor. Saved documents get it in their
/// image folder with a relative src; unsaved drafts use the app's assets
/// folder, absolute. The picture is the request's body: its bytes as they
/// are where the webview sends a body (desktop, iOS), base64 where its IPC
/// carries only JSON (Android, whose webview can't read a request's body).
/// Where it goes is in the headers (`doc-path`, percent-encoded, none for a
/// draft; `ext`; `folder`; `stem`, the name asked for, if one is). Not generated (specta can't type a raw body):
/// its TypeScript side is `fs.savePastedImage`.
#[tauri::command]
pub async fn save_pasted_image(request: tauri::ipc::Request<'_>) -> Result<SavedImage, String> {
    files::fs::save_pasted_image(pasted(&request)?).await
}

/// The picture a paste sent: its bytes, and where it goes from the headers.
fn pasted(request: &tauri::ipc::Request<'_>) -> Result<PastedImage, String> {
    let header = |name: &str| -> Option<String> {
        let value = request.headers().get(name)?.to_str().ok()?;
        percent_encoding::percent_decode_str(value)
            .decode_utf8()
            .ok()
            .map(|v| v.into_owned())
    };
    Ok(PastedImage {
        bytes: body_bytes(request.body())?,
        doc_path: header("doc-path").filter(|p| !p.is_empty()),
        ext: header("ext").unwrap_or_default(),
        folder: header("folder").unwrap_or_default(),
        stem: header("stem").filter(|s| !s.is_empty()),
    })
}

#[cfg(test)]
mod picture_body_tests {
    use super::body_bytes;
    use tauri::ipc::InvokeBody;

    #[test]
    fn a_pictures_bytes_come_raw_or_as_base64() {
        let raw = InvokeBody::Raw(vec![137, 80, 78, 71]);
        assert_eq!(body_bytes(&raw).unwrap(), vec![137, 80, 78, 71]);
        let android = InvokeBody::Json(serde_json::Value::String("iVBORw==".into()));
        assert_eq!(body_bytes(&android).unwrap(), vec![137, 80, 78, 71]);
        assert!(body_bytes(&InvokeBody::Json(serde_json::json!([1, 2]))).is_err());
    }
}
