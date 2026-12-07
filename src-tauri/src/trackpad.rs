//! A finger on a Mac's trackpad, put down and lifted: what a page's wheel
//! events never say. The document's own give at its ends (the page's
//! elastic-overscroll.ts) springs back the moment the finger lifts, as a
//! Mac page does, rather than guessing from a pause. A pinch's fingers
//! too, and how far they spread at each step: WebKit stops telling the page
//! of a pinch, its end included, once what it began over has moved out
//! from under them (useZoom.ts).

/// Tells a window's page `trackpad-touch` (true: the finger is down for a
/// scroll; false: it lifted) from the scroll events AppKit hands the app,
/// and `trackpad-pinch` the same way from its magnify events, with each
/// of a pinch's steps between as `trackpad-magnify`.
/// Main thread only, once.
#[cfg(target_os = "macos")]
pub(crate) fn watch_trackpad(app: &tauri::AppHandle) {
    use objc2_app_kit::{NSEvent, NSEventMask, NSEventPhase, NSEventType};
    use std::ptr::NonNull;
    use tauri::Emitter;
    let app = app.clone();
    let block = block2::RcBlock::new(move |event: NonNull<NSEvent>| -> *mut NSEvent {
        // SAFETY: AppKit hands the block a live event and takes it back.
        let e = unsafe { event.as_ref() };
        let phase = e.phase();
        let pinch = e.r#type() == NSEventType::Magnify;
        let name = if pinch {
            "trackpad-pinch"
        } else {
            "trackpad-touch"
        };
        let down = if phase.contains(NSEventPhase::Began) {
            Some(true)
        } else if phase.intersects(NSEventPhase::Ended.union(NSEventPhase::Cancelled)) {
            Some(false)
        } else {
            None
        };
        // A pinch's step: how much further the fingers spread, of what
        // they had (0.01: a hundredth wider).
        let step = (pinch && phase.contains(NSEventPhase::Changed)).then(|| e.magnification());
        // The monitor runs on the main thread, where AppKit hands it events.
        let main = objc2::MainThreadMarker::new();
        let window = main.and_then(|mtm| e.window(mtm));
        if let (true, Some(window)) = (down.is_some() || step.is_some(), window) {
            let window = objc2::rc::Retained::as_ptr(&window) as *mut std::ffi::c_void;
            for (label, webview) in tauri::Manager::webview_windows(&app) {
                if webview.ns_window().ok() != Some(window) {
                    continue;
                }
                if let Some(down) = down {
                    let _ = app.emit_to(label.as_str(), name, down);
                }
                if let Some(step) = step {
                    let _ = app.emit_to(label.as_str(), "trackpad-magnify", step);
                }
            }
        }
        event.as_ptr()
    });
    // SAFETY: a local monitor on the main thread; the event goes on as it came.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(
            NSEventMask::ScrollWheel.union(NSEventMask::Magnify),
            &block,
        )
    };
    std::mem::forget(monitor);
}
