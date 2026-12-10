//! The window's calls into `files::links`: each hands over what it was
//! given and gives back the answer.

#[allow(unused_imports)]
pub(crate) use files::links::*;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_about_link(page: String) -> Result<(), String> {
    open_about(&page)
}

/// A link Ctrl/Cmd+clicked in a document.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_web_link(url: String) -> Result<(), String> {
    open_web(&url)
}

/// Help > Join the Community, and its row in Settings.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_community_page(language: Option<String>) -> Result<(), String> {
    open_community(language.as_deref())
}

/// Help > Online Tutorials, its row in Settings, and the tour's "Watch the
/// animation" links, which name their `clip`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_tutorials_page(
    clip: Option<String>,
    language: Option<String>,
) -> Result<(), String> {
    open_tutorials(clip.as_deref(), language.as_deref())
}

#[cfg(test)]
mod tests {
    use super::{community_url, tutorials_url};

    #[test]
    fn every_tour_clip_opens_in_every_ui_language() {
        for ui in crate::ai::ui_language::UI_LANGUAGES {
            for clip in super::TUTORIAL_CLIPS {
                let url = tutorials_url(Some(clip), Some(ui.code)).unwrap();
                assert!(url.ends_with(&format!("tutorials/#{clip}")), "{url}");
            }
        }
    }

    #[test]
    fn every_ui_language_has_its_community_page() {
        for ui in crate::ai::ui_language::UI_LANGUAGES {
            assert!(
                community_url(Some(ui.code)).ends_with("community/"),
                "{} has no community page",
                ui.code
            );
        }
    }
}
