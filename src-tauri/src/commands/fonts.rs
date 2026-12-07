//! The window's calls into `files::fonts`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::files::fonts::*;
#[allow(unused_imports)]
use serde::Serialize;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn system_font_families() -> Vec<FontFamily> {
    ::files::fonts::system_font_families().await
}
