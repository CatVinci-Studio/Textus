//! Where a plugin's file paths may lead: inside the open folder, past no
//! link out of it, into nothing hidden and no other plugin's storage.

use std::path::{Component, Path, PathBuf};

/// `path` resolved inside the open folder `root`: as [`inside`], and in no
/// hidden folder or file of it - .git's hooks and config, an editor's or
/// another app's settings, .env - which hold tokens, or which a write could
/// turn into code that runs. The folder's own .textus is the user's writing
/// (instructions, library, memory, skills), which a sync carries; nothing
/// hidden inside it. Obsidian's shared settings are open too.
pub(crate) fn in_folder(root: &Path, path: &Path) -> Result<PathBuf, String> {
    let resolved = inside(root, path)?;
    let base = std::fs::canonicalize(root).map_err(|e| e.to_string())?;
    let shut = resolved
        .strip_prefix(&base)
        .map(|rel| shut_in_folder(&rel.to_string_lossy().replace('\\', "/")))
        .unwrap_or(true);
    if shut {
        return Err(
            "Files and folders whose names start with \".\" aren't open to plugins.".to_string(),
        );
    }
    Ok(resolved)
}

/// The rules for hidden files, one file with the window's
/// (src/panels/plugins/store/hidden-rules.json).
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct HiddenRules {
    never: String,
    open_folders: Vec<String>,
    open_files: Vec<String>,
}

static RULES: std::sync::LazyLock<HiddenRules> = std::sync::LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../../src/panels/plugins/store/hidden-rules.json"
    ))
    .expect("src/panels/plugins/store/hidden-rules.json is the hidden files' rules")
});

/// Whether `rel` (from the folder's top, forward slashes) is shut to
/// plugins: in something hidden, unless one of the folder's own hidden
/// folders (.textus, the user's writing a sync carries) or a setting
/// another app shares (Obsidian's, with no secrets and nothing that runs).
/// The window's shutInFolder reads the same rules.
pub(crate) fn shut_in_folder(rel: &str) -> bool {
    if RULES.open_files.iter().any(|f| f == rel) {
        return false;
    }
    rel.split('/').enumerate().any(|(i, part)| {
        part.starts_with('.') && !(i == 0 && RULES.open_folders.iter().any(|f| f == part))
    })
}

/// `path` in the open folder for plugin `id`: as [`in_folder`], and not in
/// another plugin's storage there (`.textus/plugins/<other>/`).
pub(crate) fn plugin_path(root: &Path, path: &Path, id: &str) -> Result<PathBuf, String> {
    let resolved = in_folder(root, path)?;
    let base = std::fs::canonicalize(root).map_err(|e| e.to_string())?;
    let rel = resolved.strip_prefix(&base).unwrap_or(&resolved);
    if let [".textus", "plugins", owner, ..] = rel
        .components()
        .map(|c| c.as_os_str().to_str().unwrap_or(""))
        .collect::<Vec<_>>()
        .as_slice()
    {
        if *owner != id {
            return Err("Another plugin's files aren't open to this one.".to_string());
        }
    }
    Ok(resolved)
}

/// Hidden files other apps keep at a folder's top that hold no secrets and
/// that plugins read for them: Obsidian Vim's settings, WakaTime's project
/// name, the Git branch checked out, what Git leaves out. Read only; the
/// rest of .git stays shut.
const READ_ONLY_HIDDEN: [&str; 4] = [
    ".obsidian.vimrc",
    ".wakatime-project",
    ".git/HEAD",
    ".gitignore",
];

/// `path` from `root`, with forward slashes; whole if it isn't under it.
pub(crate) fn relative(root: &str, path: &str) -> String {
    let slashed = path.replace('\\', "/");
    let root = root.replace('\\', "/");
    slashed
        .strip_prefix(root.trim_end_matches('/'))
        .map_or(slashed.as_str(), |rest| rest.trim_start_matches('/'))
        .to_string()
}

/// Whether `path` (from `root`, or whole) is one of READ_ONLY_HIDDEN.
pub(crate) fn read_only_hidden(root: &str, path: &str) -> bool {
    READ_ONLY_HIDDEN.contains(&relative(root, path).as_str())
}

/// Hidden names never open to a plugin, wherever they are: keys, tokens,
/// what runs, other plugins' storage (hidden-rules.json's `never`).
static NEVER_HIDDEN: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
    regex::Regex::new(&format!("(?i){}", RULES.never)).expect("a valid pattern")
});

/// Whether a plugin may ask for `hidden:<path>`: a file under a hidden
/// folder or a hidden file of the open folder, named from its top, none
/// of whose parts is a secret's.
pub(crate) fn hidden_file_path(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    path.len() <= 200
        && path
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_.- /".contains(c))
        && parts[0].starts_with('.')
        && parts
            .iter()
            .all(|p| !p.is_empty() && *p != "." && *p != "..")
        && !parts.iter().any(|p| NEVER_HIDDEN.is_match(p))
}

/// A name that is no part of a plugin: hidden (`.env`, `.git`) or
/// node_modules. What its folder serves, lists, installs and exports
/// leaves these out.
pub(crate) fn not_plugin_file(name: &std::ffi::OsStr) -> bool {
    name.to_string_lossy().starts_with('.') || name == "node_modules"
}

/// Whether `rel` passes through such a name (`.env`, `.git/config`).
pub(crate) fn hidden_part(rel: &Path) -> bool {
    rel.components()
        .any(|c| matches!(c, Component::Normal(n) if not_plugin_file(n)))
}

/// `path` resolved inside `root`: no `..`, and still under `root` after
/// following links in the part that exists; the rest is kept as named.
pub(crate) fn inside(root: &Path, path: &Path) -> Result<PathBuf, String> {
    let root = std::fs::canonicalize(root).map_err(|e| format!("{}: {e}", root.display()))?;
    let path = if path.is_absolute() {
        path.to_path_buf()
    } else {
        root.join(path)
    };
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err("A path with \"..\" is refused.".to_string());
    }
    let mut existing = path.clone();
    let mut missing: Vec<std::ffi::OsString> = Vec::new();
    while !existing.exists() {
        match existing.file_name() {
            Some(name) => missing.push(name.to_os_string()),
            None => break,
        }
        if !existing.pop() {
            break;
        }
    }
    let mut resolved = std::fs::canonicalize(&existing).map_err(|e| e.to_string())?;
    for name in missing.into_iter().rev() {
        resolved.push(name);
    }
    if resolved.starts_with(&root) {
        Ok(resolved)
    } else {
        Err(format!("{} is outside the folder.", path.display()))
    }
}
