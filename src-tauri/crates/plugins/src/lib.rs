//! Plugins: which are installed, which are on and what each was granted, and
//! the calls their sandboxed code makes through the app window. Each check is
//! made again here, so a window bug can't grant more than the user did.

pub mod access;
#[cfg(desktop)]
pub mod agents;
pub mod ai;
pub mod ai_tools;
pub mod app_tools;
pub mod approval;
pub mod builtin;
pub mod catalog;
pub mod dev;
pub mod document_types;
pub mod export;
pub mod ext_stats;
pub mod files;
pub mod git;
pub mod host;
pub mod http;
pub mod install;
pub mod manifest;
pub mod metadata;
pub mod read_tool;
pub mod scripts;
pub mod ssh;
pub mod state;
pub mod store;
pub mod theme_gallery;
pub mod themes;
pub mod uri;
pub mod workspace;

use std::path::PathBuf;

/// The manifest's file name in a plugin's folder.
pub const MANIFEST: &str = "textus-plugin.json";

/// `plugins/` in the app's data folder.
pub fn plugins_root() -> Result<PathBuf, String> {
    Ok(::files::own::data()?.join("plugins"))
}

/// `plugin-data/<id>/` in the app's data folder.
pub fn data_dir(id: &str) -> Result<PathBuf, String> {
    require_id(id)?;
    Ok(::files::own::data()?.join("plugin-data").join(id))
}

/// A plugin id is `publisher.name`, lowercase letters, digits and dashes:
/// safe as a folder name on every system, never `..` or a separator.
pub fn require_id(id: &str) -> Result<(), String> {
    let valid = |part: &str| {
        !part.is_empty()
            && part.len() <= 64
            && part
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
            && !part.starts_with('-')
    };
    match id.split_once('.') {
        Some((publisher, name)) if valid(publisher) && valid(name) => Ok(()),
        _ => Err(format!("\"{id}\" is not a plugin id (publisher.name).")),
    }
}

#[cfg(test)]
mod tests {
    use super::require_id;

    #[test]
    fn an_id_is_publisher_dot_name() {
        assert!(require_id("catvinci.pdf-viewer").is_ok());
        assert!(require_id("a1.b2").is_ok());
        for bad in [
            "pdf",
            "Catvinci.pdf",
            "catvinci.",
            ".pdf",
            "catvinci.pdf.viewer",
            "../x.y",
            "a.b/c",
            "a.-b",
        ] {
            assert!(require_id(bad).is_err(), "{bad}");
        }
    }
}
