//! The window's calls into `plugins::catalog::skills`: each hands over what it was given
//! and gives back the answer.

#[allow(unused_imports)]
use super::*;
#[allow(unused_imports)]
pub(crate) use ::plugins::catalog::skills::*;

/// The skills the catalog last fetched (or kept) lists.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn skill_catalog() -> Vec<SkillEntry> {
    ::plugins::catalog::skills::skill_catalog()
}

/// Installs skill `name` from the catalog last fetched into the global skills/
/// folder, after checking it. Returns its path.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn skill_install_catalog(name: String) -> Result<String, String> {
    ::plugins::catalog::skills::skill_install_catalog(name).await
}
