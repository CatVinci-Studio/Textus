//! What the user approved in granting a plugin a permission, kept with the
//! grant as a digest: the permission and what it lets the plugin do (for
//! `agents`, the programs it runs). When the plugin's code changes, one rule
//! for every permission: a grant whose digest differs for the new manifest is
//! dropped, and asked for again. Code from another source (another package
//! file, another developer folder) was approved for nothing: it starts off,
//! with no grant and none of the secrets kept for the code before it.

use super::state::PluginEntry;
use sha2::{Digest, Sha256};
use std::path::Path;

/// For each permission whose approval covers more than its name, the
/// manifest's part it covers.
const COVERS: &[(&str, &str)] = &[("agents", "/contributes/agents")];

/// Where an install from the catalog comes from: the catalog says which
/// plugin it is, so each of its versions is the same code's.
pub const CATALOG: &str = "catalog";

/// The digest of what granting `permission` approves, read from `manifest`.
pub fn digest(manifest: &str, permission: &str) -> String {
    let value: serde_json::Value = serde_json::from_str(manifest).unwrap_or_default();
    let covered = COVERS
        .iter()
        .filter(|(p, _)| *p == permission)
        .filter_map(|(_, at)| value.pointer(at))
        .map(|v| v.to_string())
        .collect::<Vec<_>>();
    let mut hasher = Sha256::new();
    hasher.update(permission.as_bytes());
    for part in covered {
        hasher.update([0]);
        hasher.update(part.as_bytes());
    }
    ::files::ids::hex(&hasher.finalize())
}

/// Records what each of the entry's grants approves, by `manifest`.
pub fn approve(entry: &mut PluginEntry, manifest: &str) {
    entry.approved = entry
        .granted
        .iter()
        .map(|g| (g.clone(), digest(manifest, g)))
        .collect();
}

/// A package file's source: its files' digest, so only the same bytes are
/// the same code.
pub fn package_source(dir: &Path) -> Result<String, String> {
    let mut files = Vec::new();
    collect(dir, dir, &mut files)?;
    files.sort();
    let mut hasher = Sha256::new();
    for (name, path) in files {
        hasher.update(name.as_bytes());
        hasher.update([0]);
        hasher.update(std::fs::read(path).map_err(|e| e.to_string())?);
        hasher.update([0]);
    }
    Ok(format!("file:{}", ::files::ids::hex(&hasher.finalize())))
}

fn collect(
    root: &Path,
    dir: &Path,
    out: &mut Vec<(String, std::path::PathBuf)>,
) -> Result<(), String> {
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let path = entry.map_err(|e| e.to_string())?.path();
        if path.is_dir() {
            collect(root, &path, out)?;
        } else {
            let name = path.strip_prefix(root).unwrap_or(&path);
            out.push((name.to_string_lossy().replace('\\', "/"), path));
        }
    }
    Ok(())
}

/// The plugin's code is now `manifest`'s, from `source`; `before` is the
/// manifest it had, if known. Returns whether the code is another source's,
/// whose secrets the caller lets go.
pub fn code_changed(
    entry: &mut PluginEntry,
    before: Option<&str>,
    manifest: &str,
    source: &str,
) -> bool {
    // Kept from before sources were: the catalog's updates were the same
    // code, anything else another's.
    let same = match entry.source.as_deref() {
        Some(was) => was == source,
        None => source == CATALOG,
    };
    if !same {
        *entry = PluginEntry {
            source: Some(source.to_string()),
            ..PluginEntry::default()
        };
        return true;
    }
    // Grants from before digests were kept: approved as the code was then.
    let then = before.unwrap_or(manifest);
    for granted in &entry.granted {
        if !entry.approved.contains_key(granted) {
            entry
                .approved
                .insert(granted.clone(), digest(then, granted));
        }
    }
    let approved = std::mem::take(&mut entry.approved);
    entry
        .granted
        .retain(|g| approved.get(g) == Some(&digest(manifest, g)));
    approve(entry, manifest);
    entry.source = Some(source.to_string());
    // Installed now, so no longer a developer folder; Official only once the
    // catalog says so (catalog.rs).
    entry.dev_path = None;
    entry.official = false;
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    const V1: &str = r#"{"permissions":["agents","files.read"],
        "contributes":{"agents":[{"id":"a","command":"run-a"}]}}"#;

    fn granted(entry: &PluginEntry) -> Vec<&str> {
        entry.granted.iter().map(String::as_str).collect()
    }

    fn entry(source: Option<&str>) -> PluginEntry {
        let mut entry = PluginEntry {
            enabled: true,
            granted: vec!["agents".into(), "files.read".into()],
            source: source.map(str::to_string),
            ..PluginEntry::default()
        };
        approve(&mut entry, V1);
        entry
    }

    #[test]
    fn an_update_keeps_each_grant_whose_approval_still_holds() {
        let mut same = entry(Some(CATALOG));
        assert!(!code_changed(&mut same, Some(V1), V1, CATALOG));
        assert_eq!(granted(&same), ["agents", "files.read"]);
        // Other programs to run: that grant alone is asked for again.
        let v2 = V1.replace("run-a", "run-b");
        assert!(!code_changed(&mut same, Some(V1), &v2, CATALOG));
        assert_eq!(granted(&same), ["files.read"]);
        assert!(same.enabled);
    }

    #[test]
    fn another_sources_code_starts_off_with_nothing() {
        let mut other = entry(Some(CATALOG));
        assert!(code_changed(&mut other, Some(V1), V1, "file:ab"));
        assert!(!other.enabled && other.granted.is_empty());
        assert_eq!(other.source.as_deref(), Some("file:ab"));
        // The same package again is the same code.
        other.enabled = true;
        other.granted = vec!["files.read".into()];
        approve(&mut other, V1);
        assert!(!code_changed(&mut other, Some(V1), V1, "file:ab"));
        assert_eq!(granted(&other), ["files.read"]);
    }

    #[test]
    fn grants_from_before_digests_are_judged_by_the_code_they_were_given_for() {
        let mut old = entry(None);
        old.approved.clear();
        let v2 = V1.replace("run-a", "run-b");
        assert!(!code_changed(&mut old, Some(V1), &v2, CATALOG));
        assert_eq!(granted(&old), ["files.read"]);
        // A file over one from before is another's code, as it always was.
        let mut old = entry(None);
        old.approved.clear();
        assert!(code_changed(&mut old, Some(V1), V1, "file:cd"));
    }
}
