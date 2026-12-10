//! The window's calls into `plugins::themes`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::plugins::themes::*;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn save_theme_css(id: String, variant: String, css: String) -> Result<(), String> {
    ::plugins::themes::save_theme_css(id, variant, css).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn load_theme_css(id: String, variant: String) -> Result<Option<String>, String> {
    ::plugins::themes::load_theme_css(id, variant).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn delete_theme(id: String) -> Result<(), String> {
    ::plugins::themes::delete_theme(id).await
}
