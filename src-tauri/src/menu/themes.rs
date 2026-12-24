//! View › Editor theme: the themes there are to choose, the one in force
//! ticked with the View menu's other checks (`set_menu_checks`).

use super::*;

/// Theme items carry the theme's id: "theme:<id>".
pub(crate) const THEME_PREFIX: &str = "theme:";

/// One theme, as the frontend sends it (`setMenuThemes` in
/// src/platform/ipc-app.ts).
#[derive(serde::Deserialize, Clone, PartialEq)]
#[cfg_attr(test, derive(specta::Type))]
pub struct ThemeMenuItem {
    pub(crate) id: String,
    pub(crate) name: String,
}

/// The themes the frontend last sent, kept for every rebuild.
#[derive(Default)]
pub(crate) struct ThemeMenu(pub(crate) Mutex<Vec<ThemeMenuItem>>);

/// The themes installed now, the menu bar built again when they change. The
/// native menu bar is macOS's; elsewhere the window draws its own.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn set_menu_themes(app: AppHandle, themes: Vec<ThemeMenuItem>) {
    #[cfg(target_os = "macos")]
    {
        if let Some(state) = app.try_state::<ThemeMenu>() {
            super::keep_and_rebuild(&app, &state.0, themes);
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, themes);
}
