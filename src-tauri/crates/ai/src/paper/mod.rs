//! The long-form paper agent: a topic researched, outlined, approved by the
//! user, then drafted section by section (docs/design/ai-paper.md). This
//! module holds what the stages share - the paper, its research dossier and
//! outline, the research budget - and how they are kept on disk. Its shapes
//! are generated into src/platform/bindings/ai-paper.ts (`npm run bindings`).

pub mod brief;
pub mod budget;
pub mod checks;
pub mod choose;
pub mod claims;
pub mod delegate;
pub mod draft;
pub mod drafting;
pub mod events;
pub mod figures;
pub mod finish;
pub mod genre;
pub mod grounding;
pub mod handover;
pub mod helper;
pub mod model;
pub mod notes;
pub mod outline;
pub mod prompts;
pub mod research;
pub mod review;
pub mod sources;
pub mod status;
pub mod store;
pub mod stream;
pub mod throttle;
pub mod timeline;
pub mod tuning;
pub mod web_figures;

use crate::agent::Session;
use budget::KeepSpent;
pub use budget::{BudgetCounts, ResearchBudget, SharedBudget};
pub use events::{PaperEvent, PaperPhase, SectionStatus, SourceEntry};
pub use genre::{Genre, GenreForm};
#[cfg(test)]
use status::progress;
pub use store::{
    clear_sections, load, load_section, new_id, paper_root, save, save_section, PaperFiles,
};

use serde::{Deserialize, Serialize};

/// The folder paper `id` is kept in, in the session's project; None for a
/// new id.
fn session_root(session: &Session, id: Option<&str>) -> Result<std::path::PathBuf, String> {
    paper_root(session.doc_path, session.workspace_root, id)
}

/// One paper being written. Kept as `.textus/papers/<id>/paper.json`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Paper {
    pub id: String,
    pub topic: String,
    /// What kind of piece it is; a paper kept before genres is a paper.
    #[serde(default)]
    pub genre: Genre,
    /// The language it is written in, a BCP 47 tag ("zh", "en").
    pub language: String,
    /// How long the finished text should be, in characters.
    pub target_chars: u32,
    /// What its research may still spend; kept so a resumed paper can't
    /// start over with a full budget.
    pub budget: ResearchBudget,
    /// How far it has come, so a paper stopped - or the app quit - goes on
    /// from there.
    #[serde(default)]
    pub stage: PaperStage,
    /// Whether a question's researcher may hand parts of it to helpers of
    /// its own: the user's choice, set again on every run.
    #[serde(default)]
    pub sub_helpers: bool,
}

/// How far a paper has come.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum PaperStage {
    /// Begun: its research is kept question by question in
    /// `research.json`, and as the dossier once it is whole.
    #[default]
    Researching,
    /// Researched and outlined; waiting for the outline to be approved.
    Outlined,
    /// Its outline approved: being drafted, its sections kept as written.
    Drafting,
    /// Drafted, reviewed and revised: only finishing is left, so going on
    /// doesn't review and revise it again.
    Reviewed,
    /// Written into its document.
    Done,
}

/// What the research helpers found. Kept as `dossier.json`.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Dossier {
    pub notes: Vec<Note>,
    /// The sources the notes cite, numbered once for the whole paper: what
    /// `Note::sources` and the text's `[n]` point at, and the reference list.
    #[serde(default)]
    pub sources: Vec<aicompat::agent::Source>,
}

/// One finding: a claim and what supports it.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Note {
    /// "n1", "n2", ...: what an outline section's `evidence` names.
    pub id: String,
    /// The research question it answers.
    pub question: String,
    pub claim: String,
    pub evidence: String,
    /// Words taken verbatim from a source, if any.
    pub quote: Option<String>,
    /// The sources' numbers in the paper's source book.
    pub sources: Vec<u32>,
    pub leads: Vec<Lead>,
    /// How much of its sources the note was checked against.
    #[serde(default)]
    pub grounding: Grounding,
    /// The passage of a source the note rests on, in the source's words.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub excerpt: Option<String>,
    /// Figures the note gives that its sources didn't, kept because its
    /// researcher sent it again unchanged.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unmatched: Vec<String>,
}

/// How much of its sources a note was checked against.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum Grounding {
    /// None of them was shown to the researcher (a page the provider's own
    /// search cited, an address from a plugin), or the note is older than
    /// the checks.
    #[default]
    Unchecked,
    /// Cited by an address nothing showed it: no search, read or the
    /// provider's own search (a plugin's or a tool's, or one made up).
    Unread,
    /// Search snippets or abstracts only.
    Snippet,
    /// A page read in full, or a file.
    Read,
}

/// A picture or a data set a note's source has that a figure could use.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Lead {
    pub kind: LeadKind,
    pub description: String,
    pub url: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum LeadKind {
    Image,
    Data,
}

/// The plan the user approves before drafting. Kept as `outline.json`.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Outline {
    pub thesis: String,
    pub sections: Vec<OutlineSection>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct OutlineSection {
    pub title: String,
    pub key_points: Vec<String>,
    /// The dossier notes it draws on, by id.
    pub evidence: Vec<String>,
    pub target_words: u32,
    pub figures: Vec<FigurePlan>,
}

/// A figure the section will have, and how it is made.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct FigurePlan {
    pub kind: FigureKind,
    /// What to draw: a picture prompt, the diagram or chart to make from
    /// which notes, or the picture to look for.
    pub spec: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub enum FigureKind {
    /// A picture made by the image service (`textus-picture:`).
    Generated,
    Mermaid,
    /// A ```chart block from the dossier's data.
    Chart,
    /// A picture found on the web, with its source and licence.
    Web,
}

/// What starting a paper takes. Mirrored in src/platform/bindings/ai-paper.ts.
#[derive(Deserialize, Debug)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PaperRequest {
    /// What every request names: provider, project, image model, the
    /// conversation whose attached files its research reads (copied into
    /// the paper's folder when it starts, so going on with it needs none).
    #[serde(flatten)]
    pub request: crate::agent::AgentRequest,
    /// The paper to go on with, or the id a new one is kept under; None
    /// for a new id.
    pub id: Option<String>,
    pub topic: String,
    /// What kind of piece to write; None for the model to choose from the
    /// topic.
    #[serde(default)]
    pub genre: Option<Genre>,
    /// The language it is written in, a BCP 47 tag.
    pub language: String,
    /// Its length in characters; None for the genre's, or the model's
    /// choice.
    #[serde(default)]
    pub target_chars: Option<u32>,
    /// Research hands parts of a question to helpers of its own.
    #[serde(default)]
    pub sub_helpers: bool,
}

/// Researches and outlines a paper on `topic` in the document's project,
/// kept in `.textus/papers/<id>/`; a paper begun before goes on from what
/// it kept. Stopped like any request, by `ai_cancel` with `request_id`.
pub async fn ai_paper_run(
    window: String,
    request: PaperRequest,
    channel: crate::sink::Sink<PaperEvent>,
) -> Result<Paper, String> {
    let PaperRequest {
        request,
        id,
        topic,
        genre,
        language,
        target_chars,
        sub_helpers,
    } = request;
    let session = request.session()?;
    let root = session_root(&session, id.as_deref())?;
    let project = crate::workspace::project_root(session.doc_path, session.workspace_root);
    let entry = session.entry;
    // A paper begun before goes on from what it kept: its research, its
    // outline, what its research may still spend.
    let kept = id.as_deref().and_then(|id| load(&root, id).ok());
    // As many pictures as one send may make, the paper's own limit aside:
    // the outline plans no more than can be drawn.
    let mut research_budget = kept
        .as_ref()
        .map_or_else(ResearchBudget::for_paper, |f| f.paper.budget.renewed());
    let mut images = research_budget.limits.images;
    let image_cap = session.pictures(&request).map_or(0, |run| run.limit as u32);
    research_budget.limits.images = images.min(image_cap);
    let budget = std::sync::Arc::new(SharedBudget::new(research_budget));
    let native = session.native_search();
    let service = request.search_service();
    let can_search = native.is_some() || service.is_some();
    let web = crate::web::WebPlan::new(true, native, service, &[])
        .with_budget(budget.clone())
        .keeping_seen_text();
    let send = |event: PaperEvent| {
        let _ = channel.send(event);
    };
    send(PaperEvent::WebSearch {
        available: can_search,
    });
    crate::cancel::cancellable(request.request_id.clone(), async {
        let agent = session.agent(native).await?;
        let throttled = throttle::Throttled::new(&agent, entry.paper_at_once);
        let agent = model::Metered {
            inner: &throttled,
            budget: &budget,
        };
        let mut files = match kept {
            Some(kept) => kept,
            None => {
                let (genre, target_chars) = match genre {
                    Some(genre) => (genre, genre.length(target_chars)),
                    None => choose::choose(&agent, &topic, target_chars).await,
                };
                let mut limits = ResearchBudget::for_genre(genre).limits;
                images = limits.images;
                limits.images = images.min(image_cap);
                budget.limit(limits);
                send(PaperEvent::Genre {
                    genre,
                    target_chars,
                    form: genre.form(),
                });
                PaperFiles {
                    paper: Paper {
                        id: id.unwrap_or_else(new_id),
                        topic,
                        genre,
                        language,
                        target_chars,
                        budget: budget.snapshot(),
                        stage: PaperStage::Researching,
                        sub_helpers,
                    },
                    dossier: Dossier::default(),
                    outline: None,
                }
            }
        };
        // Kept at once, so a paper stopped while researching is found and
        // begun again.
        save(&root, &files)?;
        let conversation = crate::scratch::with_attachments(request.conversation.as_deref());
        let paper_folder =
            store::keep_attachments(&root, &files.paper.id, conversation.as_deref())?;
        let mut keep_spent = KeepSpent {
            root: &root,
            id: files.paper.id.clone(),
            budget: budget.clone(),
            images,
            done: false,
        };
        if files.dossier.notes.is_empty() {
            let ctx = research::context(
                project.as_deref(),
                paper_folder.as_deref(),
                entry.supports_vision,
            );
            let tools = research::shared_tools(
                project.as_deref(),
                paper_folder.is_some(),
                entry.supports_vision,
                crate::agent::installed_tools(window.as_str()).await,
            );
            let kit = research::Kit {
                tools: &tools,
                ctx: &ctx,
            };
            // What a run stopped mid-research kept: its questions, and the
            // notes of those it finished.
            let id = files.paper.id.clone();
            let keep = |p: &research::ResearchProgress| {
                // Best kept: a write that fails costs only going on from it.
                let _ = store::save_research(&root, &id, p);
            };
            let progress = research::Progress {
                kept: store::load_research(&root, &id),
                keep: &keep,
            };
            let dossier =
                research::research(&agent, &files.paper, &web, &budget, &send, &kit, progress)
                    .await?;
            // Questions cut short would leave it thin: going on asks them again,
            // the finished ones kept.
            if agent.spent() {
                return Err(budget::STEPS_SPENT.to_string());
            }
            files.dossier = dossier;
            files.paper.budget = keep_spent.spent();
            // Kept before the outline, so a failed outline doesn't cost the
            // research.
            save(&root, &files)?;
            // Whole now, in the dossier; one left behind is never read again.
            let _ = store::clear_research(&root, &files.paper.id);
        }
        let outline = match files.outline.clone() {
            Some(outline) => outline,
            None => {
                send(PaperEvent::Phase {
                    phase: PaperPhase::Outlining,
                });
                // Outlined, like everything written, as the user asks of
                // their writing; researched plainly.
                let guidance = session.guidance(&files.paper.topic);
                let guided = crate::agent::Guided {
                    inner: &agent,
                    guidance: &guidance,
                };
                outline::make_outline(&guided, &files.paper, &files.dossier, &send).await?
            }
        };
        files.outline = Some(outline.clone());
        if files.paper.stage == PaperStage::Researching {
            files.paper.stage = PaperStage::Outlined;
        }
        files.paper.budget = keep_spent.spent();
        save(&root, &files)?;
        keep_spent.done = true;
        send(PaperEvent::OutlineReady { outline });
        send(PaperEvent::Phase {
            phase: PaperPhase::AwaitingOutline,
        });
        Ok(files.paper)
    })
    .await
}

#[cfg(test)]
mod draft_tests;
#[cfg(test)]
mod finish_tests;
#[cfg(test)]
mod live;
#[cfg(test)]
mod research_tests;
#[cfg(test)]
mod tests;
