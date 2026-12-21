use serde::Serialize;
use std::path::{Component, Path, PathBuf};
use tokio::fs;

pub mod copy_into;
pub mod dropped;
pub mod listing;
mod pictures;
pub use pictures::*;

/// The file types File > Open offers: Markdown first, then text, Word and any
/// file. None on macOS, where NSOpenPanel has no type menu, so no filter means
/// "All files".
pub fn open_document_filters(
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

pub fn one(name: &str, ext: &str) -> Vec<(String, Vec<String>)> {
    vec![(name.to_string(), vec![ext.to_string()])]
}

/// GTK and the desktop portal return the name as typed ("notes"), where Windows
/// and macOS append the filter's extension; a name with no extension gets the default.
pub fn with_default_extension(path: String, ext: &str) -> String {
    if Path::new(&path).extension().is_some() {
        path
    } else {
        format!("{path}.{ext}")
    }
}

pub fn require_non_empty(path: &str) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("empty path".to_string());
    }
    Ok(())
}

/// Millisecond mtime of a file, or None if it doesn't exist; the frontend
/// compares it to detect external modifications.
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

pub async fn read_text_file(path: String) -> Result<String, String> {
    require_non_empty(&path)?;
    crate::own::not_a_secret(&path)?;
    let bytes = fs::read(&path).await.map_err(|e| e.to_string())?;
    crate::text_encoding::decode_or_error(&bytes)
        .map(|(text, _)| text)
        .map_err(|e| e.to_string())
}

/// Reads a file as base64, to inline a CSS theme's local `url(...)` assets: a
/// runtime `<style>` tag has no base to resolve relative paths against.
pub async fn read_binary_file_base64(path: String) -> Result<String, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    require_non_empty(&path)?;
    crate::own::not_a_secret(&path)?;
    let bytes = fs::read(&path).await.map_err(|e| e.to_string())?;
    Ok(STANDARD.encode(bytes))
}

/// `save_pasted_image` of a picture file on disk (dropped or picked from a
/// file manager), copied there by the backend: its bytes never cross to the
/// webview and back as base64. Its TypeScript side is `fs.saveImageFile`.
pub async fn save_image_file(
    doc_path: Option<String>,
    source: String,
    ext: String,
    folder: String,
    stem: Option<String>,
) -> Result<SavedImage, String> {
    require_non_empty(&source)?;
    crate::own::not_a_secret(&source)?;
    save_new_image(doc_path, &ext, &folder, stem, move |dir, name| {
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

/// A picture pasted into a document (none for a draft): its bytes, its
/// extension, the folder setting, and the name asked for, if one is.
pub struct PastedImage {
    pub bytes: Vec<u8>,
    pub doc_path: Option<String>,
    pub ext: String,
    pub folder: String,
    pub stem: Option<String>,
}

/// Writes a pasted picture where its document keeps pictures.
pub async fn save_pasted_image(pasted: PastedImage) -> Result<SavedImage, String> {
    let PastedImage {
        bytes,
        doc_path,
        ext,
        folder,
        stem,
    } = pasted;
    save_new_image(doc_path, &ext, &folder, stem, move |dir, name| {
        write_new_file_sync(dir, name, &bytes, false)
    })
    .await
}

/// Where a new picture of `doc_path` goes, written there by `write` (on the
/// blocking pool) under `stem` or a fresh `image-<time>.<ext>` (numbered when
/// the name is taken), and the src to link it by.
pub async fn save_new_image(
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
        None => draft_assets_dir()?,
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
pub async fn migrate_draft_images(
    doc_path: String,
    srcs: Vec<String>,
    folder: String,
    source_doc_path: Option<String>,
) -> Result<Vec<ImageMigration>, String> {
    require_non_empty(&doc_path)?;
    let draft_assets_dir = draft_assets_dir()?;
    migrate_images(
        Path::new(&doc_path),
        srcs,
        &folder,
        source_doc_path.as_deref().map(Path::new),
        &draft_assets_dir,
    )
    .await
}

pub async fn migrate_images(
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

pub async fn write_text_file(path: String, contents: String) -> Result<(), String> {
    require_non_empty(&path)?;
    crate::own::not_a_secret(&path)?;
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
pub async fn create_text_file(path: String, contents: String) -> Result<(), String> {
    require_non_empty(&path)?;
    crate::own::not_a_secret(&path)?;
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
pub async fn write_base64_file(path: String, data: String) -> Result<(), String> {
    use base64::Engine;
    require_non_empty(&path)?;
    crate::own::not_a_secret(&path)?;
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
pub async fn move_picture_to_trash(doc_path: Option<String>, path: String) -> Result<(), String> {
    let assets = draft_assets_dir().ok();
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
    use super::new_image_name;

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
