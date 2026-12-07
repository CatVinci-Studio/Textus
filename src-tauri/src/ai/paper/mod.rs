//! The window's calls into `ai::paper`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod drafting;
pub(crate) mod figures;
pub(crate) mod status;

#[allow(unused_imports)]
use crate::ai::agent::Session;
#[allow(unused_imports)]
pub(crate) use ::ai::paper::*;
#[allow(unused_imports)]
use budget::KeepSpent;
#[allow(unused_imports)]
pub(crate) use budget::{BudgetCounts, ResearchBudget, SharedBudget};
#[allow(unused_imports)]
pub(crate) use events::{PaperEvent, PaperPhase, SectionStatus, SourceEntry};
#[allow(unused_imports)]
pub(crate) use genre::{Genre, GenreForm};
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use status::progress;
#[allow(unused_imports)]
pub(crate) use store::{
    clear_sections, load, load_section, new_id, paper_root, save, save_section, PaperFiles,
};

/// Researches and outlines a paper on `topic` in the document's project,
/// kept in `.textus/papers/<id>/`; a paper begun before goes on from what
/// it kept. Stopped like any request, by `ai_cancel` with `request_id`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn ai_paper_run(
    window: tauri::Window,
    request: PaperRequest,
    channel: tauri::ipc::Channel<PaperEvent>,
) -> Result<Paper, String> {
    ::ai::paper::ai_paper_run(
        window.label().to_string(),
        request,
        ::ai::sink::Sink::new(move |event| channel.send(event).is_ok()),
    )
    .await
}
