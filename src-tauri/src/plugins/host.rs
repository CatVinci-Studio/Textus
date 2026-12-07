//! What the plugins ask of the app that holds them: its scheduler, its
//! notifications, which editor window a chat serves. The app says how
//! once, at launch (`set`); with no app (a test) nothing is asked.

use std::sync::OnceLock;

pub struct Host {
    /// Plugins were switched on or off: paused jobs may run again.
    pub rearm: fn(),
    /// A plugin uninstalled: its scheduled jobs go.
    pub forget_plugin: fn(plugin: &str),
    /// A notification's link was opened: the click of the one with this id.
    pub notification_clicked: fn(id: &str),
    /// The editor window a detached chat serves, when `label` names one.
    pub editor_for_chat: fn(label: &str) -> Option<String>,
    /// Lets the plugins' index of the documents hear what changed on disk.
    pub tell_caches: fn(),
}

static HOST: OnceLock<Host> = OnceLock::new();

pub fn set(host: Host) {
    let _ = HOST.set(host);
}

pub(crate) fn rearm() {
    if let Some(host) = HOST.get() {
        (host.rearm)();
    }
}

pub(crate) fn forget_plugin(plugin: &str) {
    if let Some(host) = HOST.get() {
        (host.forget_plugin)(plugin);
    }
}

pub(crate) fn notification_clicked(id: &str) {
    if let Some(host) = HOST.get() {
        (host.notification_clicked)(id);
    }
}

pub(crate) fn editor_for_chat(label: &str) -> Option<String> {
    (HOST.get()?.editor_for_chat)(label)
}

pub(crate) fn tell_caches() {
    if let Some(host) = HOST.get() {
        (host.tell_caches)();
    }
}
