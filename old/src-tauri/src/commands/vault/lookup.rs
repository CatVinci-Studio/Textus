//! A vault's indexed files as links look them up: by path and by name,
//! without case. Each lookup used to lowercase every path in the vault for
//! each spelling it tried; a note of 2,000 links in a vault of 50,000 files
//! lowercased hundreds of millions of strings.

use std::collections::HashMap;
use std::ops::Deref;
use std::sync::OnceLock;

/// The vault's files, relative to its root with `/`, in the walk's order.
pub(crate) struct VaultIndex {
    files: Vec<String>,
    /// Built on the first lookup, for as long as the index is kept.
    lookup: OnceLock<Lookup>,
}

struct Lookup {
    /// Each lowercased path: the first file with it.
    by_path: HashMap<String, usize>,
    /// Each lowercased file name: the files with it, in order.
    by_name: HashMap<String, Vec<usize>>,
}

/// The last part of a `/`-separated path.
fn name_of(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

impl From<Vec<String>> for VaultIndex {
    fn from(files: Vec<String>) -> Self {
        VaultIndex {
            files,
            lookup: OnceLock::new(),
        }
    }
}

impl Deref for VaultIndex {
    type Target = [String];
    fn deref(&self) -> &[String] {
        &self.files
    }
}

impl VaultIndex {
    fn lookup(&self) -> &Lookup {
        self.lookup.get_or_init(|| {
            let mut by_path = HashMap::with_capacity(self.files.len());
            let mut by_name: HashMap<String, Vec<usize>> = HashMap::new();
            for (i, file) in self.files.iter().enumerate() {
                let lower = file.to_lowercase();
                by_name
                    .entry(name_of(&lower).to_string())
                    .or_default()
                    .push(i);
                by_path.entry(lower).or_insert(i);
            }
            Lookup { by_path, by_name }
        })
    }

    /// The first file whose path, lowercased, is `lower`.
    pub(super) fn at_path(&self, lower: &str) -> Option<&str> {
        let i = *self.lookup().by_path.get(lower)?;
        Some(&self.files[i])
    }

    /// The files whose path, lowercased, is `lower` or ends with `/lower`:
    /// among those named as its last part is, in order.
    pub(super) fn ending_with(&self, lower: &str) -> Vec<&str> {
        let tail = format!("/{lower}");
        let Some(named) = self.lookup().by_name.get(name_of(lower)) else {
            return Vec::new();
        };
        named
            .iter()
            .map(|&i| self.files[i].as_str())
            .filter(|file| {
                let file = file.to_lowercase();
                file == lower || file.ends_with(&tail)
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_what_a_scan_lowercasing_every_path_finds() {
        let files: Vec<String> = [
            "Note.md",
            "a/note.md",
            "a/NOTE.md",
            "b/c/Note.md",
            "Straße/Öl.md",
            "x/İ.md",
            "x/y/note.md.md",
            "deep/a/note.md",
        ]
        .map(String::from)
        .to_vec();
        let index = VaultIndex::from(files.clone());
        let spellings = [
            "note.md",
            "a/note.md",
            "c/note.md",
            "straße/öl.md",
            "öl.md",
            "i̇.md",
            "note.md.md",
            "y/note.md.md",
            "missing.md",
            "",
            "a/",
        ];
        for lower in spellings {
            let scanned = files.iter().find(|p| p.to_lowercase() == lower);
            assert_eq!(index.at_path(lower), scanned.map(String::as_str), "{lower}");
            let tail = format!("/{lower}");
            let scanned: Vec<&str> = files
                .iter()
                .filter(|p| {
                    let p = p.to_lowercase();
                    p == lower || p.ends_with(&tail)
                })
                .map(String::as_str)
                .collect();
            assert_eq!(index.ending_with(lower), scanned, "{lower}");
        }
    }
}
