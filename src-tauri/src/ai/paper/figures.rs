//! The window's calls into `ai::paper::figures`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::checks::Problem;
#[allow(unused_imports)]
use super::checks::{chart_holds, fence_spans, fences};
#[allow(unused_imports)]
use super::PaperEvent;
#[allow(unused_imports)]
pub(crate) use ::ai::paper::figures::*;
#[allow(unused_imports)]
use futures_util::future::BoxFuture;
#[allow(unused_imports)]
use serde::Serialize;
#[allow(unused_imports)]
use std::collections::HashMap;
#[allow(unused_imports)]
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
#[allow(unused_imports)]
use std::sync::{Arc, LazyLock, Mutex};
#[allow(unused_imports)]
use std::time::Duration;
#[allow(unused_imports)]
use tokio::sync::oneshot;

/// What the window made of the blocks `drawFigures` `call_id` sent: for
/// each, in order, why it couldn't be drawn, or null.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ai_paper_figures_drawn(call_id: String, errors: Vec<Option<String>>) {
    ::ai::paper::figures::ai_paper_figures_drawn(call_id, errors)
}
