//! The window's calls into `ai::paper::drafting`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::*;
#[allow(unused_imports)]
pub(crate) use ::ai::paper::drafting::*;

/// Drafts paper `id` from its saved outline: every section written and kept
/// beside the paper, the whole reviewed and the sections it faults revised
/// once, then each sent as `sectionDrafted`, in order - nothing is proposed
/// before the review, so no proposal is replaced after it. Stopped like any
/// request, by `ai_cancel` with `request_id`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn ai_paper_draft(
    request: DraftRequest,
    channel: tauri::ipc::Channel<PaperEvent>,
) -> Result<(), String> {
    ::ai::paper::drafting::ai_paper_draft(
        request,
        ::ai::sink::Sink::new(move |event| channel.send(event).is_ok()),
    )
    .await
}
