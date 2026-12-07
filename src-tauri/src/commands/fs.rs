use serde::Serialize;
use std::path::{Component, Path, PathBuf};
use tokio::fs;

pub(crate) mod copy_into;
pub(crate) mod drag_out;
pub(crate) mod dropped;
pub(crate) mod listing;
mod pictures;
mod secrets;
pub(crate) use pictures::*;
pub(crate) use secrets::not_a_secret;

/// The file types File > Open offers: Markdown first, then text, Word and any
/// file. None on macOS, where NSOpenPanel has no type menu, so no filter means
/// "All files".
fn open_document_filters(
    text: &str,
    word: &str,
    all: &str,
) -> Vec<(String, &'static [&'static str])> {
    if cfg!(any(target_os = "macos", target_os = "ios")) {
        return Vec::new();
    }
    vec![
        ("Markdown".to_string(), &crate::extract::MARKDOWN_EXTENSIONS),
        (text.to_string(), &["txt", "text"]),
        (word.to_string(), &["docx"]),
        // rfd writes it out as the any-file pattern each dialog takes.
        (all.to_string(), &["*"]),
    ]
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

fn one(name: &str, ext: &str) -> Vec<(String, Vec<String>)> {
    vec![(name.to_string(), vec![ext.to_string()])]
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

/// GTK and the desktop portal return the name as typed ("notes"), where Windows
/// and macOS append the filter's extension; a name with no extension gets the default.
pub(crate) fn with_default_extension(path: String, ext: &str) -> String {
    if Path::new(&path).extension().is_some() {
        path
    } else {
        format!("{path}.{ext}")
    }
}

pub(crate) fn require_non_empty(path: &str) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("empty path".to_string());
    }
    Ok(())
}

/// Millisecond mtime of a file, or None if it doesn't exist; the frontend
/// compares it to detect external modifications.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn file_mtime_ms(path: String) -> Result<Option<f64>, String> {
    require_non_empty(&path)?;
    match fs::metadata(&path).await {
        Ok(meta) => {
            let modified = meta.modified().map_err(|e| e.to_string())?;
            let ms = modified
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|e| e.to_string())?
                .as_millis() as f64;
            Ok(Some(ms))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn read_text_file(app: tauri::AppHandle, path: String) -> Result<String, String> {
    require_non_empty(&path)?;
    not_a_secret(&app, &path)?;
    fs::read_to_string(&path).await.map_err(|e| e.to_string())
}

/// Reads a file as base64, to inline a CSS theme's local `url(...)` assets: a
/// runtime `<style>` tag has no base to resolve relative paths against.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn read_binary_file_base64(
    app: tauri::AppHandle,
    path: String,
) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    require_non_empty(&path)?;
    not_a_secret(&app, &path)?;
    let bytes = fs::read(&path).await.map_err(|e| e.to_string())?;
    Ok(STANDARD.encode(bytes))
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
pub async fn save_pasted_image(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<SavedImage, String> {
    let bytes = body_bytes(request.body())?;
    let header = |name: &str| -> Option<String> {
        let value = request.headers().get(name)?.to_str().ok()?;
        percent_encoding::percent_decode_str(value)
            .decode_utf8()
            .ok()
            .map(|v| v.into_owned())
    };
    let doc_path = header("doc-path").filter(|p| !p.is_empty());
    let ext = header("ext").unwrap_or_default();
    let folder = header("folder").unwrap_or_default();
    let stem = header("stem").filter(|s| !s.is_empty());
    save_new_image(&app, doc_path, &ext, &folder, stem, move |dir, name| {
        write_new_file_sync(dir, name, &bytes, false)
    })
    .await
}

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

/// `save_pasted_image` of a picture file on disk (dropped or picked from a
/// file manager), copied there by the backend: its bytes never cross to the
/// webview and back as base64. Its TypeScript side is `fs.saveImageFile`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn save_image_file(
    app: tauri::AppHandle,
    doc_path: Option<String>,
    source: String,
    ext: String,
    folder: String,
    stem: Option<String>,
) -> Result<SavedImage, String> {
    require_non_empty(&source)?;
    not_a_secret(&app, &source)?;
    save_new_image(&app, doc_path, &ext, &folder, stem, move |dir, name| {
        copy_new_file_sync(dir, name, Path::new(&source))
    })
    .await
}

/// The name a new picture is first tried under: the stem asked for, made
/// safe as a file's, else `image-<time>`.
fn new_image_name(stem: Option<&str>, stamp: u128, ext: &str) -> String {
    match stem {
        Some(stem) => format!("{}.{ext}", crate::ids::safe_file_stem(stem, "image", 120)),
        None => format!("image-{stamp}.{ext}"),
    }
}

/// Where a new picture of `doc_path` goes, written there by `write` (on the
/// blocking pool) under `stem` or a fresh `image-<time>.<ext>` (numbered when
/// the name is taken), and the src to link it by.
async fn save_new_image(
    app: &tauri::AppHandle,
    doc_path: Option<String>,
    ext: &str,
    folder: &str,
    stem: Option<String>,
    write: impl FnOnce(&Path, &str) -> std::io::Result<String> + Send + 'static,
) -> Result<SavedImage, String> {
    if !ext.chars().all(|c| c.is_ascii_alphanumeric()) || ext.is_empty() {
        return Err("invalid extension".to_string());
    }
    let (folder, conventions) = match doc_path.as_deref() {
        Some(doc) => match crate::conventions::attachment_folder(Path::new(doc)) {
            Some((folder, conventions)) => (Some(folder), Some(conventions)),
            None => (Some(ImageFolder::resolve(Path::new(doc), folder)?), None),
        },
        None => (None, None),
    };
    let dir = match &folder {
        Some(folder) => folder.dir.clone(),
        None => draft_assets_dir(app)?,
    };
    fs::create_dir_all(&dir).await.map_err(|e| e.to_string())?;

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    let first = new_image_name(stem.as_deref(), stamp, ext);
    let into = dir.clone();
    let name = tokio::task::spawn_blocking(move || write(&into, &first))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;

    let embed = conventions.as_ref().and_then(|c| {
        crate::conventions::wiki_embed(c, Path::new(doc_path.as_deref()?), &dir.join(&name))
    });
    let written = dir.join(&name).to_string_lossy().to_string();
    let (src, path) = match folder {
        Some(folder) => (folder.src(&name), Some(written)),
        None => (pictures::markdown_path(&written), None),
    };
    Ok(SavedImage { src, embed, path })
}

/// Brings a document's images into the image folder of the file it was just
/// saved as, rewriting each `src`: a draft's pasted images are moved, and on Save
/// As images relative to the old document are copied. Anything else is left alone.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn migrate_draft_images(
    app: tauri::AppHandle,
    doc_path: String,
    srcs: Vec<String>,
    folder: String,
    source_doc_path: Option<String>,
) -> Result<Vec<ImageMigration>, String> {
    require_non_empty(&doc_path)?;
    let draft_assets_dir = draft_assets_dir(&app)?;
    migrate_images(
        Path::new(&doc_path),
        srcs,
        &folder,
        source_doc_path.as_deref().map(Path::new),
        &draft_assets_dir,
    )
    .await
}

pub(super) async fn migrate_images(
    doc_path: &Path,
    srcs: Vec<String>,
    folder: &str,
    source_doc_path: Option<&Path>,
    draft_assets_dir: &Path,
) -> Result<Vec<ImageMigration>, String> {
    let folder = ImageFolder::resolve(doc_path, folder)?;
    // Saved into the folder it was in: its relative links all still hold.
    let source_dir = source_doc_path
        .and_then(Path::parent)
        .filter(|dir| Some(*dir) != doc_path.parent());

    let mut results = Vec::with_capacity(srcs.len());
    for old in srcs {
        let path = Path::new(&old);
        let new = if path.is_absolute() || path.has_root() {
            // Not a draft-origin image: skipped, not a failure. `new: None` is only for
            // an image found here that failed to move.
            if path.parent() != Some(draft_assets_dir) {
                continue;
            }
            let moved = copy_image(path, &folder.dir).await;
            if moved.is_some() {
                let _ = fs::remove_file(path).await;
            }
            moved
        } else {
            let Some(from) = source_dir.map(|dir| dir.join(path)) else {
                continue;
            };
            if !crate::media::is_picture(&from)
                || !fs::metadata(&from).await.is_ok_and(|m| m.is_file())
            {
                continue;
            }
            copy_image(&from, &folder.dir).await
        };
        results.push(ImageMigration {
            old,
            new: new.map(|name| folder.src(&name)),
        });
    }
    Ok(results)
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn write_text_file(
    app: tauri::AppHandle,
    path: String,
    contents: String,
) -> Result<(), String> {
    require_non_empty(&path)?;
    not_a_secret(&app, &path)?;
    if let Some(parent) = Path::new(&path).parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .await
                .map_err(|e| e.to_string())?;
        }
    }
    crate::atomic::write(Path::new(&path), contents)
        .await
        .map_err(|e| e.to_string())
}

/// Writes `contents` to a new file at `path`, never over one: a name taken,
/// even by a file that can't be read, is refused with `exists`. How an
/// untitled draft's autosave claims its name - a check and then a write
/// could replace a file the check couldn't see or another app made between.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn create_text_file(
    app: tauri::AppHandle,
    path: String,
    contents: String,
) -> Result<(), String> {
    require_non_empty(&path)?;
    not_a_secret(&app, &path)?;
    create_new_text(Path::new(&path), contents.as_bytes()).await
}

async fn create_new_text(path: &Path, contents: &[u8]) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .await
        .map_err(crate::errors::exists_or)?;
    let written = async {
        file.write_all(contents).await?;
        file.sync_all().await
    }
    .await;
    if let Err(e) = written {
        drop(file);
        // Made here a moment ago, so no one else's file goes.
        let _ = fs::remove_file(path).await;
        return Err(e.to_string());
    }
    crate::disk::hub::announce(&[path]);
    Ok(())
}

/// A file's bytes, sent as base64: what a plugin's export format made, at
/// the place the user picked in the save dialog.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn write_base64_file(
    app: tauri::AppHandle,
    path: String,
    data: String,
) -> Result<(), String> {
    use base64::Engine;
    require_non_empty(&path)?;
    not_a_secret(&app, &path)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| e.to_string())?;
    crate::atomic::write(Path::new(&path), bytes)
        .await
        .map_err(|e| e.to_string())
}

/// Moves a picture that an accepted AI picture replaced to the Trash, once the
/// user said so; never deletes it.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn move_picture_to_trash(
    app: tauri::AppHandle,
    doc_path: Option<String>,
    path: String,
) -> Result<(), String> {
    let assets = draft_assets_dir(&app).ok();
    let file = may_trash_picture(
        assets.as_deref(),
        doc_path.as_deref().map(Path::new),
        Path::new(&path),
    )?;
    crate::atomic::user_file_to_trash(&file, None)
        .map_err(|e| format!("Couldn't move the old picture to the Trash: {e}"))
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod picture_body_tests {
    use super::{body_bytes, new_image_name};
    use tauri::ipc::InvokeBody;

    #[test]
    fn a_pictures_bytes_come_raw_or_as_base64() {
        let raw = InvokeBody::Raw(vec![137, 80, 78, 71]);
        assert_eq!(body_bytes(&raw).unwrap(), vec![137, 80, 78, 71]);
        let android = InvokeBody::Json(serde_json::Value::String("iVBORw==".into()));
        assert_eq!(body_bytes(&android).unwrap(), vec![137, 80, 78, 71]);
        assert!(body_bytes(&InvokeBody::Json(serde_json::json!([1, 2]))).is_err());
    }

    #[test]
    fn a_new_picture_takes_the_name_asked_for_and_never_a_path() {
        assert_eq!(new_image_name(None, 17, "png"), "image-17.png");
        assert_eq!(
            new_image_name(Some("夏天 photo"), 17, "jpg"),
            "夏天-photo.jpg"
        );
        assert_eq!(new_image_name(Some("../../x"), 17, "png"), "x.png");
        assert_eq!(new_image_name(Some("//"), 17, "png"), "image.png");
    }
}
