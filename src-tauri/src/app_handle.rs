//! The running app, for the code that isn't handed it: what the libraries
//! ask of their host (`files::host`) is answered through it.

use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_opener::OpenerExt;

static APP: OnceLock<AppHandle> = OnceLock::new();

/// The app, once it has started; none in a test.
#[cfg_attr(mobile, allow(dead_code))]
pub(crate) fn get() -> Option<&'static AppHandle> {
    APP.get()
}

/// Keeps the app and tells the libraries how to reach its windows. First
/// in `setup`.
pub(crate) fn set(app: &AppHandle) {
    let _ = APP.set(app.clone());
    let (all, windows, one, url, path, shown) = (
        app.clone(),
        app.clone(),
        app.clone(),
        app.clone(),
        app.clone(),
        app.clone(),
    );
    files::host::set(files::host::Host {
        emit: Box::new(move |event, payload| {
            let _ = all.emit(event, payload);
        }),
        emit_windows: Box::new(move |event, payload| {
            for label in windows.windows().into_keys() {
                let _ = windows.emit_to(
                    tauri::EventTarget::webview_window(&label),
                    event,
                    payload.clone(),
                );
            }
        }),
        emit_to: Box::new(move |window, event, payload| {
            one.emit_to(window, event, payload).is_ok()
        }),
        open_url: Box::new(move |link| {
            url.opener()
                .open_url(link, None::<String>)
                .map_err(|e| e.to_string())
        }),
        open_path: Box::new(move |place| {
            path.opener()
                .open_path(place, None::<&str>)
                .map_err(|e| e.to_string())
        }),
        reveal: Box::new(move |place| {
            shown
                .opener()
                .reveal_item_in_dir(place)
                .map_err(|e| e.to_string())
        }),
    });
}
