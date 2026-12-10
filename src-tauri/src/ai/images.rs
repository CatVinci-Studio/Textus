//! The window's calls into `ai::images`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::ai::agent::StreamEvent;
#[allow(unused_imports)]
use crate::ai::tools::{Access, ProposalLedger, Run, Tool, EDITING_MODES};
#[allow(unused_imports)]
pub(crate) use ::ai::images::*;
#[allow(unused_imports)]
use aicompat::agent::{AgentTurn, ImageAttachment, ToolCall, ToolOutput, ToolSpec};
#[allow(unused_imports)]
use aicompat::images::{self as gen, Aspect, GeneratedImage, ImageApi, ImageTarget};
#[allow(unused_imports)]
pub(crate) use inline::place_pictures;
#[allow(unused_imports)]
pub(crate) use inline::InlinePictures;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use serde_json::{json, Value};
#[allow(unused_imports)]
use std::sync::atomic::{AtomicUsize, Ordering};
#[allow(unused_imports)]
use std::sync::Mutex;

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn list_image_providers() -> Vec<ImageProviderEntry> {
    ::ai::images::list_image_providers()
}

/// A picture, once it is made: the frame in the document waits on this.
/// Its error is why it wasn't made, in the service's words.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn ai_generated_image(id: String) -> Result<GeneratedImageData, String> {
    ::ai::images::ai_generated_image(id).await
}

/// Asks again for a picture that wasn't made - the same description, to
/// the same service - leaving the others alone; ai_generated_image then
/// waits for it as for any picture.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ai_retry_generated_image(id: String) -> Result<(), String> {
    ::ai::images::ai_retry_generated_image(id)
}

/// The description a proposed picture was drawn from, for the writer to
/// change (ai_redraw_generated_image); none once it is gone.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ai_generated_image_prompt(id: String) -> Option<String> {
    ::ai::images::ai_generated_image_prompt(id)
}

/// Draws a proposed picture again from the writer's description, leaving
/// the others alone; ai_generated_image then waits for it as for any
/// picture.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ai_redraw_generated_image(id: String, prompt: String) -> Result<(), String> {
    ::ai::images::ai_redraw_generated_image(id, prompt)
}

/// Lets a picture go: its proposal was rejected, or it was saved. One
/// still being made is stopped, and nothing more is paid for it.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ai_discard_generated_image(id: String) {
    ::ai::images::ai_discard_generated_image(id)
}
