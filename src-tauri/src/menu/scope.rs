//! Which of the menu bar's items answer now, by where the keys are in the
//! window in front: each window says (src/shell/menu/front-window-menu.ts,
//! the TS side of `MenuKeyScope`). A Mac's bar takes its key equivalents
//! whatever the page's focus, so an item acting on the document would act
//! behind a dialog or a text field; here it is turned off and its key taken
//! away while it can't apply. The scope is a fact of each window: the bar
//! shows the focused window's, and a window that never said (a plugin's)
//! counts as a text field.

use super::*;
use tauri::menu::MenuItem;

/// Where the keys are, as the frontend reports it (its TS type is
/// generated from this: src/platform/bindings).
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, serde::Deserialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "kebab-case")]
pub enum MenuKeyScope {
    /// The document, or the window's own controls.
    #[default]
    Document,
    /// A text field outside the document (a search box, the AI's).
    Field,
    /// A modal dialog.
    Modal,
}

/// What an item needs to stay on.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Needs {
    /// The document's text at the caret.
    Text,
    /// No dialog over the window.
    Window,
    /// Nothing: always on (Quit, a Mac's own Undo).
    Nothing,
}

/// Whether an item needing `needs` answers in `scope`.
pub(crate) fn answers(needs: Needs, scope: MenuKeyScope) -> bool {
    matches!(
        (needs, scope),
        (Needs::Nothing, _) | (_, MenuKeyScope::Document) | (Needs::Window, MenuKeyScope::Field)
    )
}

/// An own item of the bar, its key as built, and what it needs; or a
/// submenu filled apart (Open Recent, Plugins), turned off whole.
pub(crate) enum Gated {
    Item(MenuItem<Wry>, Option<String>, Needs),
    Check(CheckMenuItem<Wry>, Option<String>, Needs),
    Submenu(Submenu<Wry>, Needs),
}

#[derive(Default)]
pub(crate) struct KeyScopeState {
    /// The scope the items are set for: the focused window's.
    pub(crate) scope: MenuKeyScope,
    /// Each window's own, by label, as it last said.
    pub(crate) windows: HashMap<String, MenuKeyScope>,
    pub(crate) items: Vec<Gated>,
}

#[cfg(any(target_os = "macos", test))]
impl KeyScopeState {
    /// The scope of window `label`: a window that never said is a field
    /// (nothing in it is a document the Format items could act on).
    pub(crate) fn of(&self, label: &str) -> MenuKeyScope {
        self.windows
            .get(label)
            .copied()
            .unwrap_or(MenuKeyScope::Field)
    }
}

/// The items and the scope they were last set for, kept across rebuilds.
#[derive(Default)]
pub(crate) struct MenuKeyScopes(pub(crate) Mutex<KeyScopeState>);

/// Sets every gated item for `scope`. Main thread only.
pub(crate) fn apply(state: &KeyScopeState) {
    for gated in &state.items {
        let (on, key) = match gated {
            Gated::Item(_, key, needs) | Gated::Check(_, key, needs) => {
                (answers(*needs, state.scope), key.as_deref())
            }
            Gated::Submenu(_, needs) => (answers(*needs, state.scope), None),
        };
        let key = if on { key } else { None };
        match gated {
            Gated::Item(item, ..) => {
                let _ = item.set_enabled(on);
                let _ = item.set_accelerator(key);
            }
            Gated::Check(item, ..) => {
                let _ = item.set_enabled(on);
                let _ = item.set_accelerator(key);
            }
            Gated::Submenu(menu, _) => {
                let _ = menu.set_enabled(on);
            }
        }
    }
}

/// Sets the bar for window `label`'s scope: as it comes to the front, or
/// as its own scope changes while it is there. Main thread only.
#[cfg(target_os = "macos")]
fn show_scope_of(app: &AppHandle, label: &str) {
    let Some(state) = app.try_state::<MenuKeyScopes>() else {
        return;
    };
    let mut guard = state.0.lock().unwrap();
    let scope = guard.of(label);
    if guard.scope == scope {
        return;
    }
    guard.scope = scope;
    apply(&guard);
}

/// A window came to the front: the bar takes its scope.
pub(crate) fn window_focused(app: &AppHandle, label: &str) {
    #[cfg(target_os = "macos")]
    {
        let (handle, label) = (app.clone(), label.to_string());
        let _ = app.run_on_main_thread(move || show_scope_of(&handle, &label));
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, label);
}

/// A window went: its scope is forgotten.
pub(crate) fn window_gone(app: &AppHandle, label: &str) {
    if let Some(state) = app.try_state::<MenuKeyScopes>() {
        state.0.lock().unwrap().windows.remove(label);
    }
}

/// Where the keys are in the calling window, sent as they move; the bar
/// shows it while that window is in front. macOS only: elsewhere the
/// page's key router asks its own scopes.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn set_menu_key_scope(app: AppHandle, window: tauri::WebviewWindow, scope: MenuKeyScope) {
    #[cfg(target_os = "macos")]
    {
        let label = window.label().to_string();
        if let Some(state) = app.try_state::<MenuKeyScopes>() {
            state.0.lock().unwrap().windows.insert(label.clone(), scope);
        }
        if window.is_focused().unwrap_or(false) {
            window_focused(&app, &label);
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, window, scope);
}
