//! `textus-plugin.json`: read and checked here, whole, before a plugin is
//! installed, loaded or shown. The window gets what `read` returns
//! (`types.rs`, generated into its bindings) and checks none of it again, so
//! every rule is in one place. The rules between fields and the lists are
//! data (`manifest-rules.json`, `permissions.json`) the window reads too, for
//! its labels.

mod contributes;
mod json;
mod kinds;
mod parts;
mod read;
pub mod types;
mod when;

pub use read::{read, read_value};
use serde_json::Value;
use types::PluginManifest;

/// The permissions without a host (`network:<host>` is checked apart) and
/// the platforms: one list with the frontend's.
#[derive(serde::Deserialize)]
pub(super) struct Lists {
    plain: Vec<String>,
    pub(super) platforms: Vec<String>,
    /// What a permission includes: files.write, files.read.
    includes: std::collections::HashMap<String, Vec<String>>,
}

pub(super) static LISTS: std::sync::LazyLock<Lists> = std::sync::LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../../src/panels/plugins/store/permissions.json"
    ))
    .expect("src/panels/plugins/store/permissions.json is the permissions' list")
});

/// The rules between a manifest's fields: one file with the frontend's.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Rules {
    pub(super) desktop_only: Vec<DesktopOnly>,
    pub(super) contribution_needs: Vec<ContributionNeed>,
    /// The store's categories, in its order.
    pub(super) categories: Vec<String>,
}

/// What makes a plugin the desktop's only: a field it has, or a permission
/// it names.
#[derive(serde::Deserialize)]
pub(super) struct DesktopOnly {
    pub(super) field: Option<String>,
    pub(super) permission: Option<String>,
    pub(super) error: String,
}

/// A contribution that works only with a permission.
#[derive(serde::Deserialize)]
pub(super) struct ContributionNeed {
    pub(super) contributes: String,
    pub(super) permission: String,
}

pub(super) static RULES: std::sync::LazyLock<Rules> = std::sync::LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../../src/panels/plugins/store/manifest-rules.json"
    ))
    .expect("src/panels/plugins/store/manifest-rules.json is the manifest's rules")
});

/// Whether `granted` covers `permission`: itself, or one that includes it
/// (permissions.json's `includes`: writing files includes reading them).
pub fn grants<S: AsRef<str>>(granted: &[S], permission: &str) -> bool {
    granted.iter().any(|g| {
        let g = g.as_ref();
        g == permission
            || LISTS
                .includes
                .get(g)
                .is_some_and(|inc| inc.iter().any(|p| p == permission))
    })
}

/// Whether `value` is a permission a plugin may name: one of the plain ones,
/// `commands:` a plugin, `hidden:` a hidden file to read, or `network:` and
/// `*`, a host, `*.` a domain, each maybe with `:port`.
pub fn is_permission(value: &str) -> bool {
    if LISTS.plain.iter().any(|p| p == value) {
        return true;
    }
    if let Some(plugin) = value.strip_prefix("commands:") {
        return super::require_id(plugin).is_ok();
    }
    if let Some(path) = value.strip_prefix("hidden:") {
        return super::access::paths::hidden_file_path(path);
    }
    let Some(host) = value.strip_prefix("network:") else {
        return false;
    };
    if host == "*" {
        return true;
    }
    let host = host.strip_prefix("*.").unwrap_or(host);
    let (name, port) = match host.split_once(':') {
        Some((name, port)) => (name, Some(port)),
        None => (host, None),
    };
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && port.is_none_or(|p| (1..=5).contains(&p.len()) && p.chars().all(|c| c.is_ascii_digit()))
}

/// `1.0.0`, maybe with a pre-release: `1.0.0-beta.1`.
pub(super) fn is_version(value: &str) -> bool {
    let (core, pre) = match value.split_once('-') {
        Some((core, pre)) => (core, Some(pre)),
        None => (value, None),
    };
    let parts: Vec<&str> = core.split('.').collect();
    parts.len() == 3
        && parts
            .iter()
            .all(|p| !p.is_empty() && p.chars().all(|c| c.is_ascii_digit()))
        && pre.is_none_or(|p| {
            !p.is_empty()
                && p.chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        })
}

/// The permissions `manifest` names that Textus has; none when it can't be read.
pub fn declared_permissions(manifest: &str) -> Vec<String> {
    serde_json::from_str::<Value>(manifest)
        .ok()
        .and_then(|m| m.get("permissions")?.as_array().cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(Value::as_str)
        .filter(|p| is_permission(p))
        .map(str::to_string)
        .collect()
}

/// A manifest Textus AI wrote, read as an installed one would be: what the
/// window shows of it before it is installed.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn plugin_manifest_read(text: String) -> Result<PluginManifest, String> {
    read(&text)
}

/// `manifest` (as written) checked: whether it would be read.
pub fn check(manifest: &str) -> Result<(), String> {
    read(manifest).map(|_| ())
}

#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_read;
