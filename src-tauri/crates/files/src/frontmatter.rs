//! A document's front matter, found one way everywhere (the frontend's
//! reader takes the same cases: src/platform/utils/frontmatter-cases.json): a first
//! line of `---`, closed by `---` or `...`; a byte-order mark, CRLF line
//! ends and spaces after the fences allowed.

/// The front matter of a text and what follows it.
pub struct FrontMatter<'a> {
    /// Its lines between the fences, line ends dropped.
    pub lines: Vec<&'a str>,
    /// The text after the closing fence, as written.
    pub body: &'a str,
    /// The line the body starts on (0-based, in the text without its BOM).
    pub body_line: usize,
}

impl FrontMatter<'_> {
    /// Its YAML, the lines joined with `\n`.
    pub fn yaml(&self) -> String {
        self.lines.join("\n")
    }
}

/// `text` without a leading byte-order mark.
pub fn without_bom(text: &str) -> &str {
    text.strip_prefix('\u{feff}').unwrap_or(text)
}

/// The front matter `text` opens with; None without one, or unclosed.
pub fn split(text: &str) -> Option<FrontMatter<'_>> {
    let text = without_bom(text);
    let mut lines = text.split_inclusive('\n');
    let bare = |line: &str| line.trim_end_matches(['\n', '\r']).trim_end().to_string();
    let first = lines.next()?;
    if bare(first) != "---" {
        return None;
    }
    let mut offset = first.len();
    let mut header = Vec::new();
    for (i, line) in lines.enumerate() {
        offset += line.len();
        if matches!(bare(line).as_str(), "---" | "...") {
            return Some(FrontMatter {
                lines: header,
                body: &text[offset..],
                body_line: i + 2,
            });
        }
        header.push(line.trim_end_matches(['\n', '\r']));
    }
    None
}

/// The `.md` files in `dir` (files only, no folder named so), in file-name
/// order; none when it can't be read. `links`: a link to a file counts too
/// (a skill kept in a dotfiles repo); memory folders take none.
pub fn md_files(dir: &std::path::Path, links: bool) -> Vec<std::path::PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut paths: Vec<_> = entries
        .flatten()
        .filter(|e| {
            if links {
                e.path().is_file()
            } else {
                e.file_type().is_ok_and(|t| t.is_file())
            }
        })
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("md"))
        .collect();
    paths.sort();
    paths
}

/// The front matter cases the app's own reader takes too: name, text,
/// its YAML if it has front matter, and its body.
#[cfg(any(test, feature = "test-kit"))]
pub fn cases() -> Vec<(String, String, Option<String>, String)> {
    let cases: Vec<serde_json::Value> = serde_json::from_str(include_str!(
        "../../../../src/platform/utils/frontmatter-cases.json"
    ))
    .unwrap();
    cases
        .iter()
        .map(|c| {
            (
                c["name"].as_str().unwrap().to_string(),
                c["text"].as_str().unwrap().to_string(),
                c["yaml"].as_str().map(str::to_string),
                c["body"].as_str().unwrap().to_string(),
            )
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_as_the_app_does() {
        for (name, text, yaml, body) in cases() {
            let found = split(&text);
            assert_eq!(found.as_ref().map(FrontMatter::yaml), yaml, "{name}");
            if let Some(found) = found {
                assert_eq!(found.body, body, "{name}");
            }
        }
    }
}

#[cfg(all(test, unix))]
mod md_files_tests {
    #[test]
    fn a_linked_file_counts_only_where_links_are_taken() {
        let dir = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.md"), "a").unwrap();
        std::fs::write(elsewhere.path().join("b.md"), "b").unwrap();
        std::os::unix::fs::symlink(elsewhere.path().join("b.md"), dir.path().join("b.md")).unwrap();
        std::fs::create_dir(dir.path().join("c.md")).unwrap();
        let names = |links| {
            super::md_files(dir.path(), links)
                .iter()
                .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
                .collect::<Vec<_>>()
        };
        assert_eq!(names(true), ["a.md", "b.md"]);
        assert_eq!(names(false), ["a.md"]);
    }
}
