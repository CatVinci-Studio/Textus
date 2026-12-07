//! The window's calls into `ai::file_changes`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::ai::project::{file_kind, is_hidden, FileKind};
#[allow(unused_imports)]
use crate::ai::tools::{Access, Run, Tool, EDITING_MODES};
#[allow(unused_imports)]
pub(crate) use ::ai::file_changes::*;
#[allow(unused_imports)]
use aicompat::agent::{ToolCall, ToolOutput, ToolSpec};
#[allow(unused_imports)]
pub(crate) use records::forget_old_records;
#[allow(unused_imports)]
use records::{load, record_of, save, set};
#[allow(unused_imports)]
use serde_json::json;
#[allow(unused_imports)]
use std::path::{Component, Path, PathBuf};
#[allow(unused_imports)]
use std::sync::Mutex;

/// The changes `ids` of `conversation`, as kept.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ai_file_changes(conversation: String, ids: Vec<String>) -> Result<Vec<FileChange>, String> {
    ::ai::file_changes::ai_file_changes(conversation, ids)
}

/// Puts the changes `ids` on disk (`on`: apply, redo) or takes them off
/// (undo), the later first when undoing. Each that can't be is left, and
/// the answer says why; the changes come back as they now are.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn ai_set_file_changes(
    conversation: String,
    ids: Vec<String>,
    on: bool,
) -> Result<(Vec<FileChange>, Vec<String>), String> {
    ::ai::file_changes::ai_set_file_changes(conversation, ids, on)
}
