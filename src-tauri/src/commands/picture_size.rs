//! The window's calls into `files::picture_size`: each hands over what it was given
//! and gives back the answer.

pub(crate) use files::picture_size::*;

/// The size `path` shows at, turned as its EXIF says (as the page shows a
/// photo); None for what can't be read this way (SVG, a missing file).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn picture_size(path: String) -> Option<PictureSize> {
    files::picture_size::picture_size(path).await
}
