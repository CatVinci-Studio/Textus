//! The window's calls into `plugins::agents`: each hands over what it was
//! given and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::plugins::agents::*;

/// Starts agent `agent` of plugin `plugin` in `cwd`; its output goes to
/// `on_output`. Returns the handle `agent_send` and `agent_stop` take.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn agent_start(
    window: tauri::WebviewWindow,
    plugin: String,
    agent: String,
    cwd: Option<String>,
    on_output: tauri::ipc::Channel<AgentOutput>,
) -> Result<u64, String> {
    ::plugins::agents::agent_start(
        window.label().to_string(),
        plugin,
        agent,
        cwd,
        ::ai::sink::Sink::new(move |event| on_output.send(event).is_ok()),
    )
    .await
}

/// Writes one protocol message to agent `handle`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn agent_send(handle: u64, line: String) -> Result<(), String> {
    ::plugins::agents::agent_send(handle, line).await
}

/// Ends agent `handle`, if it is still running.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn agent_stop(handle: u64) {
    ::plugins::agents::agent_stop(handle)
}
