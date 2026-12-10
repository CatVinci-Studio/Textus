//! The window's calls into `ai::agent::entry`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::*;
#[allow(unused_imports)]
pub(crate) use ::ai::agent::entry::*;

/// Sends one user message and returns the new turns for the frontend's
/// history, racing the request against its cancel signal (`ai::cancel`).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn ai_agent_message(
    window: tauri::Window,
    request: MessageRequest,
    on_event: tauri::ipc::Channel<StreamEvent>,
) -> Result<Vec<AgentTurn>, String> {
    ::ai::agent::entry::ai_agent_message(
        window.label().to_string(),
        request,
        ::ai::sink::Sink::new(move |event| on_event.send(event).is_ok()),
    )
    .await
}
