//! The window's calls into `ai::workspace`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use crate::ai::agent::AgentMode;
#[allow(unused_imports)]
use crate::ai::builtin;
#[allow(unused_imports)]
pub(crate) use ::ai::workspace::*;

/// The workspace as the frontend needs it: skills, the resolved project
/// folder, style profile and library. Loaded fresh each time so edits show.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn load_agent_workspace(
    doc_path: Option<String>,
    root_override: Option<String>,
) -> AgentWorkspace {
    ::ai::workspace::load_agent_workspace(doc_path, root_override).await
}

/// Every skill for a document as the `/` menu and Settings list it, hidden ones
/// left out. Both arguments None (Settings) gives built-ins and global skills.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn list_skills(
    doc_path: Option<String>,
    workspace_root: Option<String>,
) -> Vec<AgentSkill> {
    ::ai::workspace::list_skills(doc_path, workspace_root).await
}

/// Creates the global config folder (with a starter agent.md and skills/) and
/// reveals it in the file manager. Desktop only: iOS has no file manager.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_global_agent_dir(template: String) -> Result<(), String> {
    ::ai::workspace::open_global_agent_dir(template).await
}

/// Creates the global config folder if needed and returns the agent.md path,
/// which the frontend opens in the editor itself.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn ensure_global_agent_md(template: String) -> Result<String, String> {
    ::ai::workspace::ensure_global_agent_md(template)
}

/// Customize…: copies a built-in skill into the global skills/, where it
/// replaces the built-in, marked `textus-based-on`, and returns its path. An
/// existing skill of that name is never overwritten: its path is returned.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn customize_builtin_skill(name: String) -> Result<String, String> {
    ::ai::workspace::customize_builtin_skill(name).await
}

/// Reset to built-in: deletes the Customize… copies (those with
/// `textus-based-on`); a same-named skill the user wrote is notACopy. Returns
/// the deleted paths, so the frontend can close tabs that would write them back.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn reset_builtin_skill(name: String) -> Result<Vec<String>, String> {
    ::ai::workspace::reset_builtin_skill(name).await
}

/// Sets the panel modes a user's skill applies in, rewriting `textus-modes` in
/// its file. A built-in's modes are fixed.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn set_skill_modes(
    name: String,
    source: SkillSource,
    doc_path: Option<String>,
    workspace_root: Option<String>,
    modes: Vec<AgentMode>,
) -> Result<(), String> {
    ::ai::workspace::set_skill_modes(name, source, doc_path, workspace_root, modes).await
}

/// Turns a user's skill off for now, or on again, rewriting `textus-off` in
/// its file. A built-in is always on.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn set_skill_off(
    name: String,
    source: SkillSource,
    doc_path: Option<String>,
    workspace_root: Option<String>,
    off: bool,
) -> Result<(), String> {
    ::ai::workspace::set_skill_off(name, source, doc_path, workspace_root, off).await
}

/// Saves a skill a Create-mode reply wrote into the global skills/ with the
/// picked modes, over an earlier version. Returns its path. A skill that
/// runs in Create mode or reads like a prompt injection fails with
/// SKILL_NEEDS_CONFIRM and its warnings until saved again `confirmed`.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn save_written_skill(
    text: String,
    modes: Vec<AgentMode>,
    confirmed: bool,
) -> Result<String, String> {
    ::ai::workspace::save_written_skill(text, modes, confirmed).await
}

/// Deletes one of the user's global skills - one Create made, from its
/// list - to the Trash where there is one. Returns the deleted paths, so the
/// frontend can close tabs that would write them back.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn delete_global_skill(name: String) -> Result<Vec<String>, String> {
    ::ai::workspace::delete_global_skill(name).await
}

/// Copies a user-picked .md skill file into the global skills folder and returns
/// the refreshed list (None if cancelled). Stored under the skill's name, so
/// re-importing replaces the old copy.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn import_agent_skill(
    window: tauri::WebviewWindow,
) -> Result<Option<Vec<AgentSkill>>, String> {
    let picked = {
        ::files::runtime::spawn_blocking(move || {
            crate::dialogs::window_file_dialog(&window)
                .add_filter("Markdown", &["md"])
                .blocking_pick_file()
        })
        .await
        .map_err(|e| e.to_string())?
    };
    let Some(src) = picked.map(|p| p.to_string()) else {
        return Ok(None);
    };
    import_skill_file(&src).map(Some)
}
