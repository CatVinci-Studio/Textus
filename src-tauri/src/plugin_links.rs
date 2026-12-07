//! `textus://` links as the operating system hands them over: each goes to
//! the plugins (`plugins::uri`).

/// Listens for links from the operating system, and takes the one Textus
/// was started with.
#[cfg(desktop)]
pub fn listen(app: &tauri::AppHandle) {
    use tauri_plugin_deep_link::DeepLinkExt;
    // Linux (an AppImage has no installer) and a Windows dev build register the
    // scheme as they run.
    #[cfg(any(target_os = "linux", all(debug_assertions, windows)))]
    let _ = app.deep_link().register_all();
    app.deep_link().on_open_url(move |event| {
        for url in event.urls() {
            crate::plugins::uri::deliver(url.as_str());
        }
    });
    if let Ok(Some(urls)) = app.deep_link().get_current() {
        for url in urls {
            crate::plugins::uri::deliver(url.as_str());
        }
    }
}
