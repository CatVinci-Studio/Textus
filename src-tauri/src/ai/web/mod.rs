//! The window's calls into `ai::web`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
pub(crate) use ::ai::web::*;
#[allow(unused_imports)]
use aicompat::agent::{AgentTurn, StepResult};
#[allow(unused_imports)]
use aicompat::capabilities::{self, NativeSearch};
#[allow(unused_imports)]
pub(crate) use budget::{WebBudget, WebUse};
#[allow(unused_imports)]
pub(crate) use scholar::{doi_title, SEARCH_PAPERS_TOOL};
#[allow(unused_imports)]
use search::{Backend, Hit, Service};
#[allow(unused_imports)]
pub(crate) use seen::Reach;
#[allow(unused_imports)]
use serde::Serialize;
#[allow(unused_imports)]
use serde_json::Value;
#[allow(unused_imports)]
pub(crate) use sources::with_sources_in_text;
#[allow(unused_imports)]
use sources::SourceBook;
#[allow(unused_imports)]
use std::collections::HashMap;
#[allow(unused_imports)]
use std::sync::{Arc, Mutex};
#[allow(unused_imports)]
use std::time::{Duration, Instant};

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn web_search_status(
    provider: String,
    model: Option<String>,
    search_service: Option<String>,
    searxng_url: Option<String>,
) -> WebSearchStatus {
    ::ai::web::web_search_status(provider, model, search_service, searxng_url)
}
