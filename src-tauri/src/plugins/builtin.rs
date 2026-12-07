//! The plugins that come with the app: installed once, as from the catalog,
//! switched on with what they ask for. From then on each is a plugin like
//! any other: updated from the catalog, switched off or removed in Settings.
//! A later app brings a later version to one still installed; one removed
//! stays removed.

use super::install::{self, PluginFile};
use super::{approval, catalog, plugins_root, state, MANIFEST};

include!(concat!(env!("OUT_DIR"), "/builtin_plugins.rs"));

/// Whether the app's copy goes in: over an older one, or where none is and
/// none was put before.
fn due(have: Option<&str>, bundled: &str, seeded: bool) -> bool {
    match have {
        Some(have) => catalog::is_newer(have, bundled),
        None => !seeded,
    }
}

fn version_of(manifest: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(manifest).ok()?;
    Some(value.get("version")?.as_str()?.to_string())
}

/// Puts in each plugin that comes with the app and is due. Before any
/// window lists the plugins.
pub fn seed(app: &tauri::AppHandle) {
    for (id, files) in BUILTIN {
        if let Err(e) = seed_one(app, id, files) {
            eprintln!("[plugins] {id} was not put in: {e}");
        }
    }
}

fn seed_one(app: &tauri::AppHandle, id: &str, files: &[BuiltinFile]) -> Result<(), String> {
    let manifest = files
        .iter()
        .find(|(path, _)| *path == MANIFEST)
        .and_then(|(_, bytes)| std::str::from_utf8(bytes).ok())
        .ok_or("no manifest")?;
    let bundled = version_of(manifest).ok_or("no version")?;
    let before = state::read(app);
    // A developer's folder of it is the one that runs.
    if before.plugins.get(id).is_some_and(|p| p.dev_path.is_some()) {
        return Ok(());
    }
    let root = plugins_root(app)?;
    let have = catalog::installed_version(&root, id);
    let seeded = before.seeded.iter().any(|s| s == id);
    if !due(have.as_deref(), &bundled, seeded) {
        return Ok(());
    }
    let files: Vec<PluginFile> = files
        .iter()
        .filter_map(|(path, bytes)| {
            Some(PluginFile {
                path: path.to_string(),
                text: std::str::from_utf8(bytes).ok()?.to_string(),
            })
        })
        .collect();
    install::install_written(app, &files, install::Origin::Catalog)?;
    let granted = super::manifest::declared_permissions(manifest);
    state::update(app, |state| {
        if !seeded {
            state.seeded.push(id.to_string());
        }
        let entry = state.plugins.entry(id.to_string()).or_default();
        entry.official = true;
        // New here: on, with what it asks for. One already installed keeps
        // its switch and its grants (install.rs).
        if have.is_none() {
            entry.enabled = true;
            entry.granted = granted;
            entry.source = Some(approval::CATALOG.to_string());
            approval::approve(entry, manifest);
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_apps_copy_goes_in_once_and_over_an_older_one_only() {
        // Never put in, none there: in.
        assert!(due(None, "0.4.8", false));
        // Put in before and removed since: it stays removed.
        assert!(!due(None, "0.4.8", true));
        // An older one there is brought up, the same or a later one left.
        assert!(due(Some("0.4.7"), "0.4.8", true));
        assert!(due(Some("0.4.7"), "0.4.8", false));
        assert!(!due(Some("0.4.8"), "0.4.8", false));
        assert!(!due(Some("0.5.0"), "0.4.8", true));
    }

    #[test]
    fn every_plugin_that_comes_with_the_app_is_whole() {
        for id in [
            "catvinci.backlinks",
            "catvinci.clipboard-history",
            "catvinci.tags",
        ] {
            assert!(BUILTIN.iter().any(|(have, _)| *have == id), "{id}");
        }
        for (id, files) in BUILTIN {
            let manifest = files
                .iter()
                .find(|(path, _)| *path == MANIFEST)
                .map(|(_, bytes)| std::str::from_utf8(bytes).unwrap())
                .unwrap_or_else(|| panic!("{id}: no manifest"));
            super::super::manifest::check(manifest).unwrap_or_else(|e| panic!("{id}: {e}"));
            let read = super::super::manifest::read(manifest).unwrap();
            assert_eq!(read.id, *id);
            // Each script it runs is among its files, and every file is text.
            let value: serde_json::Value = serde_json::from_str(manifest).unwrap();
            for main in value["main"].as_array().into_iter().flatten() {
                let main = main.as_str().unwrap();
                assert!(files.iter().any(|(path, _)| *path == main), "{id}: {main}");
            }
            for (path, bytes) in *files {
                assert!(std::str::from_utf8(bytes).is_ok(), "{id}: {path}");
            }
        }
    }
}
