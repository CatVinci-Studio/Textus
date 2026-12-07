//! The window's calls into `ai::agent`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod entry;

#[allow(unused_imports)]
use crate::ai::cancel;
#[allow(unused_imports)]
use crate::ai::doc_blocks::{self, Document};
#[allow(unused_imports)]
use crate::ai::images::InlinePictures;
#[allow(unused_imports)]
use crate::ai::rules::Conventions;
#[allow(unused_imports)]
use crate::ai::tools::{self, ToolContext, ToolRegistry};
#[allow(unused_imports)]
use crate::ai::ui_language::UiNames;
#[allow(unused_imports)]
use crate::ai::web::{self, WebPlan};
#[allow(unused_imports)]
use crate::ai::workspace::AgentWorkspace;
#[allow(unused_imports)]
pub(crate) use ::ai::agent::*;
#[allow(unused_imports)]
use aicompat::agent::{
    run_agent_loop, run_agent_loop_steered, AgentTurn, ImageAttachment, LoopEvent, ProviderEvent,
    StepResult,
};
#[allow(unused_imports)]
use aicompat::capabilities::ThinkingLevel;
#[allow(unused_imports)]
pub(crate) use entry::*;
#[allow(unused_imports)]
use flat::flattened_chat_turn;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
pub(crate) use session::AgentRequest;
#[allow(unused_imports)]
pub(crate) use session::Session;
#[allow(unused_imports)]
use std::path::Path;
