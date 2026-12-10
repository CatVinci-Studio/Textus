//! The window's calls into `plugins::git`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::access::{checked_root, folder_path};
#[allow(unused_imports)]
use super::state::{self, PluginsState};
#[allow(unused_imports)]
pub(crate) use ::plugins::git::*;
#[allow(unused_imports)]
use process::{run, run_within, COMMIT_TIME};
#[allow(unused_imports)]
use serde::Serialize;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};

/// The writer agreed to Git running what the repository of `root` sets up,
/// hooks included. Asked by the app itself, never on a plugin's word.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn git_trust_repository(root: String) -> Result<(), String> {
    ::plugins::git::git_trust_repository(root).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_git_status(id: String, root: String) -> Result<Option<GitStatus>, String> {
    ::plugins::git::plugin_git_status(id, root).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_git_log(
    id: String,
    root: String,
    path: String,
    limit: Option<u32>,
) -> Result<Vec<GitCommit>, String> {
    ::plugins::git::plugin_git_log(id, root, path, limit).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_git_show(
    id: String,
    root: String,
    hash: String,
    path: String,
) -> Result<Option<String>, String> {
    ::plugins::git::plugin_git_show(id, root, hash, path).await
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_git_commit(
    id: String,
    root: String,
    message: String,
    paths: Vec<String>,
) -> Result<String, String> {
    ::plugins::git::plugin_git_commit(id, root, message, paths).await
}

/// Takes the remote's branches (git.sync).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_git_fetch(id: String, root: String) -> Result<(), String> {
    ::plugins::git::plugin_git_fetch(id, root).await
}

/// Sends the branch to its remote branch (git.sync).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_git_push(id: String, root: String) -> Result<(), String> {
    ::plugins::git::plugin_git_push(id, root).await
}

/// Takes the remote branch's commits in, undone on a conflict (git.sync).
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn plugin_git_pull(id: String, root: String) -> Result<(), String> {
    ::plugins::git::plugin_git_pull(id, root).await
}
