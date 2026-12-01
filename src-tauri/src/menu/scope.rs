//! Which of the menu bar's items answer now, by where the keys are: the
//! frontend says (src/app/menu/menu-key-scope.ts). A Mac's bar takes its
//! key equivalents whatever the page's focus, so an item acting on the
//! document would act behind a dialog or a text field; here it is turned
//! off and its key taken away while it can't apply.

use super::*;
use tauri::menu::MenuItem;

/// Where the keys are, as the frontend reports it.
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
    match (needs, scope) {
        (Needs::Nothing, _) | (_, MenuKeyScope::Document) => true,
        (Needs::Window, MenuKeyScope::Field) => true,
        _ => false,
    }
}

/// An own item of the bar, its key as built, and what it needs.
pub(crate) enum Gated {
    Item(MenuItem<Wry>, Option<String>, Needs),
    Check(CheckMenuItem<Wry>, Option<String>, Needs),
}

#[derive(Default)]
pub(crate) struct KeyScopeState {
    pub(crate) scope: MenuKeyScope,
    pub(crate) items: Vec<Gated>,
}

/// The items and the scope they were last set for, kept across rebuilds.
#[derive(Default)]
pub(crate) struct MenuKeyScopes(pub(crate) Mutex<KeyScopeState>);

/// Sets every gated item for `scope`. Main thread only.
pub(crate) fn apply(state: &KeyScopeState) {
    for gated in &state.items {
        let (on, key) = match gated {
            Gated::Item(_, key, needs) | Gated::Check(_, key, needs) => {
                (answers(*needs, state.scope), key)
            }
        };
        let key = if on { key.as_deref() } else { None };
        match gated {
            Gated::Item(item, ..) => {
                let _ = item.set_enabled(on);
                let _ = item.set_accelerator(key);
            }
            Gated::Check(item, ..) => {
                let _ = item.set_enabled(on);
                let _ = item.set_accelerator(key);
            }
        }
    }
}

/// Where the keys are in the front window, sent as they move. macOS only:
/// elsewhere the page's key router asks its own scopes.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn set_menu_key_scope(app: AppHandle, scope: MenuKeyScope) {
    #[cfg(target_os = "macos")]
    {
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let Some(state) = handle.try_state::<MenuKeyScopes>() else {
                return;
            };
            let mut guard = state.0.lock().unwrap();
            if guard.scope == scope {
                return;
            }
            guard.scope = scope;
            apply(&guard);
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, scope);
}
