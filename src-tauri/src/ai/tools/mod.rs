use crate::ai::agent::AgentMode;
use crate::ai::builtin;
use crate::ai::workspace::{AgentSkill, Invocation};
use aicompat::agent::{ToolCall, ToolOutput, ToolRun, ToolSpec};
use serde_json::json;
use std::future::Future;
use std::path::Path;
use std::pin::Pin;

mod conventions;
mod document;
mod edits;
mod folder;
mod joins;
use conventions::*;
pub(crate) use document::*;
pub(crate) use edits::*;
use folder::*;
pub(crate) use folder::{
    references_tool, ADD_COMMENT_TOOL_NAME, READ_FILE_TOOL_NAME, SEARCH_REFERENCES_TOOL_NAME,
};
pub use joins::JOINED_KEY;

mod ledger;
pub(crate) use ledger::*;
mod offered;
pub(crate) use offered::*;
mod budget;
pub(crate) use budget::*;

/// Everything a tool implementation needs to do its work.
pub struct ToolContext<'a> {
    /// Proposals from earlier requests the user hasn't decided on: their text is
    /// part of the document as the user sees it, so an edit may change it.
    pub undecided: &'a [crate::ai::images::UndecidedEdit],
    /// The document and its blocks, as the editor sent them.
    pub document: &'a crate::ai::doc_blocks::Document,
    /// The merged skills: built-in, global config folder, project .textus/.
    pub skills: &'a [AgentSkill],
    /// The UI language: which language's conventions a skill gets when the
    /// document is too short to tell.
    pub ui_language: &'a str,
    /// The project folder, the sandbox boundary for the file tools. None for an
    /// unsaved draft with no folder chosen, or a folder too broad, in which case
    /// the file tools aren't offered.
    pub root: Option<&'a Path>,
    /// The conversation's scratch folder, when files are attached to it: the
    /// file tools read its `attached/` beside the project folder.
    pub scratch: Option<&'a Path>,
    /// The provider takes images: the file tools then list images and read_file
    /// shows them.
    pub sees_images: bool,
    /// The writing conventions (setting and style-profile front matter)
    /// check_conventions checks against.
    pub conventions: &'a crate::ai::rules::Conventions,
    /// Library names and aliases, for the library-name rule.
    pub library: &'a [String],
    /// What this request's proposals have done so far. One context serves one
    /// request, every step of it.
    pub proposed: std::sync::Mutex<ProposalLedger>,
    /// How often this request has called each check tool (CHECK_BUDGETS).
    pub checks: std::sync::Mutex<std::collections::HashMap<&'static str, usize>>,
}

impl<'a> ToolContext<'a> {
    /// A context that knows only `document`: no skills, project, attached
    /// files, library or earlier proposals, English names, no conventions
    /// set. A request sets what it knows beside it.
    pub(crate) fn for_document(document: &'a crate::ai::doc_blocks::Document) -> Self {
        ToolContext {
            undecided: &[],
            document,
            skills: &[],
            ui_language: "en",
            root: None,
            scratch: None,
            sees_images: false,
            conventions: &NO_CONVENTIONS,
            library: &[],
            proposed: Default::default(),
            checks: Default::default(),
        }
    }

    /// [`Self::for_document`] with no document: work on the files and the
    /// web alone, as a paper's research is.
    pub(crate) fn without_document() -> ToolContext<'static> {
        static NO_DOCUMENT: crate::ai::doc_blocks::Document = crate::ai::doc_blocks::Document {
            text: String::new(),
            blocks: Vec::new(),
        };
        ToolContext::for_document(&NO_DOCUMENT)
    }
}

static NO_CONVENTIONS: std::sync::LazyLock<crate::ai::rules::Conventions> =
    std::sync::LazyLock::new(Default::default);

/// A tool the agent can call: what the model is told (name, description, JSON
/// schema), what calling it does, the modes it is offered in, and its
/// implementation.
pub struct Tool<'a> {
    pub spec: ToolSpec,
    pub access: Access,
    pub modes: &'static [AgentMode],
    pub run: Run<'a>,
}

/// What calling a tool does, which decides how its calls run
/// ([`ToolRegistry::how_to_run`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Access {
    /// Only reads (the document, the project, the web): a step's reads run
    /// together.
    ReadOnly,
    /// Proposes a change the user reviews, or changes something of
    /// Textus AI's own (a memory): one call at a time, in call order.
    Proposes,
    /// Proposes, and records what it made in its own call (generate_image's
    /// picture), which is where the frontend reads the proposal from.
    ProposesInItsCall,
}

/// The modes a tool is offered in.
pub const EVERY_MODE: &[AgentMode] = &[AgentMode::Review, AgentMode::Write, AgentMode::Create];
/// Write and Review: the modes that work on the document - reading,
/// searching and checking it, and commenting on it. Create makes things for
/// the app, not the document, so it is offered none of these.
pub const DOCUMENT_MODES: &[AgentMode] = &[AgentMode::Review, AgentMode::Write];
/// Write: the modes that change the document.
pub const EDITING_MODES: &[AgentMode] = &[AgentMode::Write];

pub type ToolFuture<'a> = Pin<Box<dyn Future<Output = ToolOutput> + Send + 'a>>;

/// A tool's implementation, by what it answers with.
pub enum Run<'a> {
    Text(fn(&ToolContext, &str) -> String),
    /// A proposal or a comment: Ok when it was made, Err with what the
    /// model has to answer when it was refused. A made one may settle the
    /// request ([`ToolOutput::settled`]).
    Proposes(fn(&ToolContext, &str) -> Result<Proposed, String>),
    /// Text and images for the model to look at (read_file).
    Seeing(fn(&ToolContext, &str) -> ToolOutput),
    /// Awaited, with what it needs captured: network work such as a search or a
    /// picture, which Stop drops in flight.
    Async(Box<dyn Fn(ToolCall) -> ToolFuture<'a> + Send + Sync + 'a>),
}

/// A proposal made: what the model is told, and for a tool that records
/// what it made in its call ([`Access::ProposesInItsCall`]), the call's
/// arguments as they are to be recorded.
#[derive(Debug, Default)]
pub struct Proposed {
    pub text: String,
    pub call_arguments: Option<String>,
}

impl From<String> for Proposed {
    fn from(text: String) -> Self {
        Self {
            text,
            call_arguments: None,
        }
    }
}

/// Whom a registry's tools are for, which decides what [`ToolRegistry::add`]
/// lets in - the one place a tool's `modes` are read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Offer {
    /// A conversation in this mode: the tools offered in it.
    Mode(AgentMode),
    /// A helper outside any conversation (a paper's researcher): only the
    /// tools every mode offers, so neither the document's nor editing get
    /// in. A plugin's or MCP server's tool is offered in every mode, so it
    /// does.
    Shared,
}

impl Offer {
    fn admits(self, modes: &[AgentMode]) -> bool {
        match self {
            Offer::Mode(mode) => modes.contains(&mode),
            Offer::Shared => EVERY_MODE.iter().all(|mode| modes.contains(mode)),
        }
    }
}

/// The tools one request offers, assembled for its mode: the built-ins with
/// something to work on, then what the request adds. The one place a tool is
/// looked up by name.
pub struct ToolRegistry<'a> {
    offer: Offer,
    tools: Vec<Tool<'a>>,
}

impl<'a> ToolRegistry<'a> {
    /// No tools yet: what `mode` offers is added to it.
    pub fn new(mode: AgentMode) -> Self {
        Self {
            offer: Offer::Mode(mode),
            tools: Vec::new(),
        }
    }

    /// No tools yet: only what every mode offers is added to it.
    pub fn shared() -> Self {
        Self {
            offer: Offer::Shared,
            tools: Vec::new(),
        }
    }

    /// The built-in tools for `mode`: the document's, then the project's
    /// ([`project_tools`] says when each is offered), in the modes that
    /// offer them.
    pub fn builtin(has_skills: bool, has_root: bool, mode: AgentMode, sees_images: bool) -> Self {
        let mut registry = Self::new(mode);
        registry.extend(document_tools());
        registry.extend(project_tools(has_skills, has_root, sees_images));
        registry
    }

    /// The project folder's file tools, for a helper with no document (a
    /// paper's researcher): [`Self::shared`] with the project's tools.
    pub fn files(sees_images: bool) -> Self {
        let mut registry = Self::shared();
        registry.extend(project_tools(false, true, sees_images));
        registry
    }

    /// Only the tool named `name`, if it is offered: what a chapter's helper has.
    pub fn only(mut self, name: &str) -> Self {
        self.tools.retain(|t| t.spec.name == name);
        self
    }

    /// Takes the tool named `name` out, if it is offered.
    pub fn remove(&mut self, name: &str) {
        self.tools.retain(|t| t.spec.name != name);
    }

    /// Adds `tool` if this registry offers it ([`Offer`]).
    pub fn add(&mut self, tool: Tool<'a>) {
        if self.offer.admits(tool.modes) {
            self.tools.push(tool);
        }
    }

    pub fn extend(&mut self, tools: impl IntoIterator<Item = Tool<'a>>) {
        for tool in tools {
            self.add(tool);
        }
    }

    pub fn specs(&self) -> Vec<ToolSpec> {
        self.tools.iter().map(|t| t.spec.clone()).collect()
    }

    /// Whether this request may change the document: its mode has
    /// propose_edit.
    pub fn edits(&self) -> bool {
        self.find(PROPOSE_EDIT_TOOL_NAME).is_some()
    }

    pub fn offers(&self, name: &str) -> bool {
        self.find(name).is_some()
    }

    fn find(&self, name: &str) -> Option<&Tool<'a>> {
        self.tools.iter().find(|t| t.spec.name == name)
    }

    /// How the agent loop runs `name`'s calls (aicompat's ToolRun). A name
    /// the model made up runs on its own, and is told it doesn't exist.
    pub fn how_to_run(&self, name: &str) -> ToolRun {
        match self.find(name).map(|t| t.access) {
            Some(Access::ReadOnly) => ToolRun::Concurrent,
            Some(Access::ProposesInItsCall) => ToolRun::Amending,
            Some(Access::Proposes) | None => ToolRun::InOrder,
        }
    }

    pub async fn execute(&self, ctx: &ToolContext<'_>, call: ToolCall) -> ToolOutput {
        if let Some(refusal) = spend_check(ctx, &call.name, &call.arguments) {
            return refusal.into();
        }
        match self.find(&call.name).map(|t| &t.run) {
            Some(Run::Text(run)) => run(ctx, &call.arguments).into(),
            Some(Run::Proposes(run)) => match run(ctx, &call.arguments) {
                // A comment settles only once the request can't edit or has
                // proposed a change: otherwise the edits may be about to follow.
                Ok(Proposed {
                    text,
                    call_arguments,
                }) => ToolOutput {
                    settled: call.name != ADD_COMMENT_TOOL_NAME || !self.edits() || {
                        ctx.proposed
                            .lock()
                            .unwrap_or_else(|e| e.into_inner())
                            .proposed_any()
                    },
                    settles_with_others: call.name == ADD_COMMENT_TOOL_NAME,
                    refused: Some(false),
                    text,
                    call_arguments,
                    ..ToolOutput::default()
                },
                Err(refusal) => ToolOutput {
                    refused: Some(true),
                    ..refusal.into()
                },
            },
            Some(Run::Seeing(run)) => run(ctx, &call.arguments),
            Some(Run::Async(run)) => run(call).await,
            None => ToolOutput {
                refused: Some(true),
                ..format!("Unknown tool: {}", call.name).into()
            },
        }
    }
}

#[cfg(test)]
mod tests;
