//! Writing conventions as the app uses them: the effective profile for a
//! document (style.md front matter, then the setting, then Automatic), and
//! platform counts.

use crate::rules::{profile, Conventions};
use crate::workspace::AgentWorkspace;

/// The conventions for documents in `ws`: the global setting as stored in
/// settings.json, and the project's style-profile front matter.
pub fn for_workspace(ws: &AgentWorkspace) -> Conventions {
    Conventions {
        setting: ::files::settings::read_setting(profile::SETTING_KEY),
        project: ws.conventions.clone(),
    }
}

/// The library's names and aliases, which shared.library-name checks.
pub fn library_names(ws: &AgentWorkspace) -> Vec<String> {
    ws.library
        .iter()
        .flat_map(|e| std::iter::once(e.name.clone()).chain(e.aliases.iter().cloned()))
        .collect()
}
