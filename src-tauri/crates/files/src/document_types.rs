//! The file types opened as documents besides Textus's own: Markdown in
//! another dress, so search, a file list and a folder's metadata read
//! them as Markdown too. Whoever adds such types (the app's extensions)
//! sets the list; everything that reads files asks here.

use std::sync::RwLock;

static EXTENSIONS: RwLock<Vec<String>> = RwLock::new(Vec::new());

/// Whether `ext` (lowercase, no dot) is an added document type now.
pub fn is_added(ext: &str) -> bool {
    !ext.is_empty()
        && EXTENSIONS
            .read()
            .is_ok_and(|list| list.iter().any(|e| e == ext))
}

/// The added document types now, in the order given.
pub fn added() -> Vec<String> {
    EXTENSIONS
        .read()
        .map(|list| list.clone())
        .unwrap_or_default()
}

/// The whole list from now on. Tests run at once and share it, so each
/// sets the same list (`["qmd"]`) and none clears it.
pub fn set(list: Vec<String>) {
    if let Ok(mut kept) = EXTENSIONS.write() {
        *kept = list;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_listed_extension_is_a_document() {
        set(vec!["qmd".into()]);
        assert!(is_added("qmd"));
        assert!(!is_added("md"));
        assert!(!is_added(""));
    }
}
