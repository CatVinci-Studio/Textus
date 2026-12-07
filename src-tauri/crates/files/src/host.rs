//! What the libraries ask of the app that holds them: an event for its
//! windows, a link or a folder opened. The app says how once, at launch
//! (`set`); with no app (a test, a tool) events go nowhere and nothing
//! opens.

use serde::Serialize;
use serde_json::Value;
use std::sync::OnceLock;

type ToAll = Box<dyn Fn(&str, Value) + Send + Sync>;
type ToWindow = Box<dyn Fn(&str, &str, Value) -> bool + Send + Sync>;
type Open = Box<dyn Fn(&str) -> Result<(), String> + Send + Sync>;

pub struct Host {
    /// An event for every listener in the app.
    pub emit: ToAll,
    /// An event for each of the app's windows, and nothing else in them.
    pub emit_windows: ToAll,
    /// An event for the window with this label: false when it couldn't be sent.
    pub emit_to: ToWindow,
    /// A web address, in the user's browser.
    pub open_url: Open,
    /// A file or a folder, in the program the system opens it with.
    pub open_path: Open,
    /// A file shown, selected, in the system's file manager.
    pub reveal: Open,
}

static HOST: OnceLock<Host> = OnceLock::new();

pub fn set(host: Host) {
    let _ = HOST.set(host);
}

fn json(payload: impl Serialize) -> Value {
    serde_json::to_value(payload).unwrap_or(Value::Null)
}

pub fn emit(event: &str, payload: impl Serialize) {
    if let Some(host) = HOST.get() {
        (host.emit)(event, json(payload));
    }
}

pub fn emit_windows(event: &str, payload: impl Serialize) {
    if let Some(host) = HOST.get() {
        (host.emit_windows)(event, json(payload));
    }
}

pub fn emit_to(window: &str, event: &str, payload: impl Serialize) -> bool {
    HOST.get()
        .is_some_and(|host| (host.emit_to)(window, event, json(payload)))
}

pub fn open_url(url: &str) -> Result<(), String> {
    match HOST.get() {
        Some(host) => (host.open_url)(url),
        None => Err("nothing here opens a link".to_string()),
    }
}

pub fn open_path(path: &str) -> Result<(), String> {
    match HOST.get() {
        Some(host) => (host.open_path)(path),
        None => Err("nothing here opens a folder".to_string()),
    }
}

pub fn reveal(path: &str) -> Result<(), String> {
    match HOST.get() {
        Some(host) => (host.reveal)(path),
        None => Err("nothing here shows a file".to_string()),
    }
}
