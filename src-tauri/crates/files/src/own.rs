//! The app's own folders (settings and keys, data, caches), told once by
//! the app as it starts: Tauri's per-user ones, or the portable build's
//! beside its program. Everything here that keeps something of the app's
//! asks this, so nothing below the app needs to know where they come from.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// The three folders, and the files among the settings that hold keys and
/// sign-ins.
pub struct Own {
    pub config: PathBuf,
    pub data: PathBuf,
    pub cache: PathBuf,
    /// File names in `config` never read or written through the window's
    /// file commands.
    pub secrets: Vec<&'static str>,
}

static OWN: OnceLock<Own> = OnceLock::new();

/// Told by the app, before anything asks.
pub fn set(own: Own) {
    let _ = OWN.set(own);
}

fn known() -> Result<&'static Own, String> {
    OWN.get()
        .ok_or_else(|| "the app's folders are not known yet".to_string())
}

/// Where the settings are kept, keys among them.
pub fn config() -> Result<PathBuf, String> {
    known().map(|own| own.config.clone())
}

pub fn data() -> Result<PathBuf, String> {
    known().map(|own| own.data.clone())
}

pub fn cache() -> Result<PathBuf, String> {
    known().map(|own| own.cache.clone())
}

/// The three, for what treats all of the app's own files alike.
pub fn all() -> Vec<PathBuf> {
    OWN.get()
        .map(|own| vec![own.config.clone(), own.data.clone(), own.cache.clone()])
        .unwrap_or_default()
}

/// Debug builds get their own files: a dev build shares the installed app's
/// config directory and must not rewrite the real settings.
pub fn file_name(stem: &str) -> String {
    format!("{}.json", dir_name(stem))
}

/// A folder of the app's own state, kept apart for debug builds as its
/// files are (drafts: a dev build must not take the app's crash drafts).
pub fn dir_name(stem: &str) -> String {
    if cfg!(debug_assertions) {
        format!("{stem}.dev")
    } else {
        stem.to_string()
    }
}

/// Where the settings are kept, as a canonical path.
pub fn real_config() -> Option<PathBuf> {
    std::fs::canonicalize(config().ok()?).ok()
}

/// Refuses `path` when it is one of the app's key files: where it really
/// is (a link elsewhere may lead here), named in any case (macOS and
/// Windows don't tell them apart), set-aside copies included.
pub fn not_a_secret(path: &str) -> Result<(), String> {
    let (Some(config), Some(own)) = (real_config(), OWN.get()) else {
        return Ok(());
    };
    if is_secret(Path::new(path), &config, &own.secrets) {
        return Err(crate::errors::error("secretsFile"));
    }
    Ok(())
}

fn is_secret(path: &Path, config: &Path, secrets: &[&str]) -> bool {
    crate::atomic::real_path(path).is_some_and(|real| {
        let name = real
            .file_name()
            .map(|n| n.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        real.parent() == Some(config)
            && secrets
                .iter()
                .any(|s| name == *s || name.starts_with(&format!("{s}.")))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_file_and_its_set_aside_copies_are_secrets_only_in_the_settings_folder() {
        let dir = tempfile::tempdir().unwrap();
        let config = std::fs::canonicalize(dir.path()).unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        for name in ["keys.json", "keys.json.bad", "notes.md"] {
            std::fs::write(config.join(name), "x").unwrap();
            std::fs::write(elsewhere.path().join(name), "x").unwrap();
        }
        let secrets = ["keys.json"];
        assert!(is_secret(&config.join("keys.json"), &config, &secrets));
        assert!(is_secret(&config.join("keys.json.bad"), &config, &secrets));
        assert!(
            is_secret(&config.join("KEYS.JSON"), &config, &secrets) || cfg!(target_os = "linux")
        );
        assert!(!is_secret(&config.join("notes.md"), &config, &secrets));
        assert!(!is_secret(
            &elsewhere.path().join("keys.json"),
            &config,
            &secrets
        ));
    }
}
