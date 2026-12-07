//! `plugins/state.json`: the switch for every plugin, and per plugin whether it
//! is on, its granted permissions and any developer folder. Only Settings
//! writes it; a plugin can't reach these commands.

use super::{plugins_root, require_id};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Mutex;

/// One write at a time, so two windows can't each overwrite the other's change.
static WRITING: Mutex<()> = Mutex::new(());

fn on() -> bool {
    true
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PluginsState {
    /// Settings › Plugins › Plugins: off stops every plugin at once.
    #[serde(default = "on")]
    pub all_on: bool,
    #[serde(default)]
    pub plugins: BTreeMap<String, PluginEntry>,
    /// The plugins that come with the app (builtin.rs) and were put in once:
    /// one the user removed since stays removed.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub seeded: Vec<String>,
}

impl Default for PluginsState {
    fn default() -> Self {
        Self {
            all_on: true,
            plugins: BTreeMap::new(),
            seeded: Vec::new(),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PluginEntry {
    #[serde(default)]
    pub enabled: bool,
    /// Permissions as the manifest names them: "files.read",
    /// "network:api.zotero.org".
    #[serde(default)]
    pub granted: Vec<String>,
    /// A plugin loaded from a folder in developer mode: that folder.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dev_path: Option<String>,
    /// Installed from the catalog as CatVinci's own: Settings marks it Official.
    /// Never set by the window.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub official: bool,
    /// What each grant approved, by permission (approval.rs): a new version
    /// keeps only the grants it still matches.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub approved: BTreeMap<String, String>,
    /// Where the code the grants were given for came from (approval.rs).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

impl PluginsState {
    /// Whether `id` is on and was granted `permission` - what every
    /// privileged call checks first. A permission that includes it counts
    /// (manifest::grants, the window's grants.ts reads the same list).
    pub fn allows(&self, id: &str, permission: &str) -> bool {
        self.all_on
            && self
                .plugins
                .get(id)
                .is_some_and(|p| p.enabled && super::manifest::grants(&p.granted, permission))
    }

    /// Whether `id` is on at all.
    pub fn runs(&self, id: &str) -> bool {
        self.all_on && self.plugins.get(id).is_some_and(|p| p.enabled)
    }
}

/// The state on disk; the default (every plugin off, the switch on) when
/// there is none yet, or when it is broken - kept aside for recovery.
pub fn read(app: &tauri::AppHandle) -> PluginsState {
    plugins_root(app)
        .ok()
        .and_then(|root| crate::json_file::read_or_set_aside(&root.join("state.json")))
        .unwrap_or_default()
}

/// Reads the state, changes it and writes it back, as one step.
pub fn update<T>(
    app: &tauri::AppHandle,
    change: impl FnOnce(&mut PluginsState) -> T,
) -> Result<T, String> {
    let _guard = WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let mut state = read(app);
    let out = change(&mut state);
    let root = plugins_root(app)?;
    crate::json_file::save_pretty(&root.join("state.json"), &state).map_err(|e| e.to_string())?;
    // What it opens as a document is searched and listed as one.
    super::document_types::refresh(app);
    // A plugin switched on again: its paused jobs may be due.
    #[cfg(desktop)]
    crate::schedule::rearm(app);
    // Every window reloads, so a plugin turned off anywhere stops everywhere.
    use tauri::Emitter;
    let _ = app.emit("plugins-changed", ());
    Ok(out)
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugins_state(app: tauri::AppHandle) -> PluginsState {
    read(&app)
}

/// Settings › Plugins › Plugins, the switch for all of them.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugins_set_all(app: tauri::AppHandle, on: bool) -> Result<(), String> {
    update(&app, |state| state.all_on = on)
}

/// Turns a plugin on or off with the permissions the user granted it. A
/// developer-mode folder is kept.
#[tauri::command(async)]
#[cfg_attr(test, specta::specta)]
pub fn plugin_set(
    app: tauri::AppHandle,
    id: String,
    enabled: bool,
    granted: Vec<String>,
) -> Result<(), String> {
    require_id(&id)?;
    // Only what its manifest asks for can be granted, whoever calls.
    let manifest = super::install::plugins_installed(app.clone())?
        .into_iter()
        .find(|p| p.id == id)
        .map(|p| p.text)
        .unwrap_or_default();
    let declared = super::manifest::declared_permissions(&manifest);
    update(&app, |state| {
        let entry = state.plugins.entry(id).or_default();
        entry.enabled = enabled;
        entry.granted = only_declared(granted, &declared);
        super::approval::approve(entry, &manifest);
    })
}

fn only_declared(granted: Vec<String>, declared: &[String]) -> Vec<String> {
    granted
        .into_iter()
        .filter(|g| declared.contains(g))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(all_on: bool, enabled: bool, granted: &[&str]) -> PluginsState {
        let mut plugins = BTreeMap::new();
        plugins.insert(
            "a.b".to_string(),
            PluginEntry {
                enabled,
                granted: granted.iter().map(|g| g.to_string()).collect(),
                ..PluginEntry::default()
            },
        );
        PluginsState {
            all_on,
            plugins,
            seeded: Vec::new(),
        }
    }

    #[test]
    fn only_what_the_manifest_asks_for_is_granted() {
        let declared = super::super::manifest::declared_permissions(
            r#"{"permissions": ["files.read", "network:api.example.com", "shell"]}"#,
        );
        assert_eq!(declared, ["files.read", "network:api.example.com"]);
        let asked = [
            "files.read",
            "files.write",
            "shell",
            "network:api.example.com",
        ];
        assert_eq!(
            only_declared(asked.iter().map(|s| s.to_string()).collect(), &declared),
            ["files.read", "network:api.example.com"]
        );
    }

    #[test]
    fn a_call_is_allowed_only_on_a_running_plugin_with_the_grant() {
        assert!(state(true, true, &["files.read"]).allows("a.b", "files.read"));
        assert!(!state(true, true, &["files.read"]).allows("a.b", "files.write"));
        assert!(!state(true, false, &["files.read"]).allows("a.b", "files.read"));
        assert!(!state(false, true, &["files.read"]).allows("a.b", "files.read"));
        assert!(!state(true, true, &["files.read"]).allows("c.d", "files.read"));
        // Writing includes reading, as the window's check has it.
        assert!(state(true, true, &["files.write"]).allows("a.b", "files.read"));
        assert!(!state(true, true, &["files.write"]).allows("a.b", "net"));
    }

    #[test]
    fn a_missing_or_partial_file_reads_as_everything_off() {
        let empty: PluginsState = serde_json::from_str("{}").unwrap();
        assert_eq!(empty, PluginsState::default());
        assert!(empty.all_on);
        let partial: PluginsState =
            serde_json::from_str(r#"{"plugins":{"a.b":{"enabled":true}}}"#).unwrap();
        assert!(partial.runs("a.b"));
        assert!(!partial.allows("a.b", "files.read"));
    }
}
