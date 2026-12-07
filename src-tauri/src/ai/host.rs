//! What the AI asks of the app that holds it: the tools the plugins give
//! a request. The app says how once, at launch (`set`); with no app (a
//! test) there are none.

use crate::ai::tools::{Run, Tool};
use std::sync::OnceLock;

pub struct Host {
    /// The tools the asking window's plugins offer.
    pub plugin_tools: fn(window: &str) -> Vec<Tool<'static>>,
    /// What the folder's index knows (tasks, backlinks, tags), answered by
    /// the asking window.
    pub folder_tools: fn(window: &str, root: &str) -> Vec<Tool<'static>>,
    /// Create mode's reading of the plugins installed.
    pub read_plugin_tool: fn() -> Option<Tool<'static>>,
}

static HOST: OnceLock<Host> = OnceLock::new();

pub fn set(host: Host) {
    let _ = HOST.set(host);
}

/// A tool that borrows nothing, for a request that borrows.
fn lent<'a>(tool: Tool<'static>) -> Tool<'a> {
    let run = match tool.run {
        Run::Text(run) => Run::Text(run),
        Run::Proposes(run) => Run::Proposes(run),
        Run::Seeing(run) => Run::Seeing(run),
        Run::Async(run) => Run::Async(Box::new(move |call| run(call))),
    };
    Tool {
        spec: tool.spec,
        access: tool.access,
        modes: tool.modes,
        run,
    }
}

pub(crate) fn plugin_tools<'a>(window: &str) -> Vec<Tool<'a>> {
    let Some(host) = HOST.get() else {
        return Vec::new();
    };
    (host.plugin_tools)(window).into_iter().map(lent).collect()
}

pub(crate) fn folder_tools<'a>(window: &str, root: &str) -> Vec<Tool<'a>> {
    let Some(host) = HOST.get() else {
        return Vec::new();
    };
    (host.folder_tools)(window, root)
        .into_iter()
        .map(lent)
        .collect()
}

pub(crate) fn read_plugin_tool<'a>() -> Option<Tool<'a>> {
    (HOST.get()?.read_plugin_tool)().map(lent)
}
