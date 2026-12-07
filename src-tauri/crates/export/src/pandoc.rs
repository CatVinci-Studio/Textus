//! Export through a pandoc the user installed: finding it, what it is
//! given for each format, and running it over the document's text.

#[cfg(desktop)]
use std::io::Write;
#[cfg(desktop)]
use std::path::{Path, PathBuf};
#[cfg(desktop)]
use std::process::Stdio;

/// Pandoc is detected, not bundled (it is ~180MB and GPL); the frontend points
/// the user to pandoc.org when it's missing.
#[cfg(desktop)]
pub fn pandoc_candidates() -> Vec<PathBuf> {
    let mut candidates = vec![
        // Works when the app inherits a shell PATH (e.g. launched via CLI).
        PathBuf::from("pandoc"),
        PathBuf::from("/opt/homebrew/bin/pandoc"),
        PathBuf::from("/usr/local/bin/pandoc"),
        PathBuf::from("/opt/local/bin/pandoc"),
        PathBuf::from("/usr/bin/pandoc"),
    ];
    if let Ok(home) = std::env::var("HOME") {
        candidates.push(PathBuf::from(home).join(".local/bin/pandoc"));
    }
    // Windows: the installer's folders, for each user or for everyone.
    for base in ["LOCALAPPDATA", "ProgramFiles"] {
        if let Ok(dir) = std::env::var(base) {
            candidates.push(PathBuf::from(dir).join("Pandoc").join("pandoc.exe"));
        }
    }
    candidates
}

/// The fixed places, then the login shell's PATH (Nix, conda…), which an
/// app opened from the Dock lacks: asking it can take seconds.
#[cfg(desktop)]
pub fn pandoc_places() -> impl Iterator<Item = PathBuf> {
    let login = std::iter::once_with(|| {
        files::programs::find_program("pandoc", &files::programs::login_path())
    })
    .flatten();
    pandoc_candidates().into_iter().chain(login)
}

/// Returns the path of a working pandoc binary, or None. GUI apps launched
/// from Finder lack the shell's PATH, so the usual install locations are probed.
#[cfg(desktop)]
pub async fn detect_pandoc() -> Option<String> {
    files::runtime::spawn_blocking(|| {
        for candidate in pandoc_places() {
            let works = files::spawn::quiet_command(&candidate)
                .arg("--version")
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .map(|s| s.success())
                .unwrap_or(false);
            if works {
                return Some(candidate.to_string_lossy().to_string());
            }
        }
        None
    })
    .await
    .ok()
    .flatten()
}

/// pandoc's arguments for exporting to `format`, before --output. The reader is
/// commonmark_x trimmed to the editor's dialect (no smart quotes or `:::`);
/// the editor's `~sub~` and `^sup^` arrive as spans the Lua filter turns.
/// Only epub gets the filename as its title, since it refuses to build without one.
#[cfg(desktop)]
pub fn pandoc_args(format: &str, title: &str) -> Vec<String> {
    let title_key = if format == "epub" {
        "title"
    } else {
        "pagetitle"
    };
    vec![
        "--from".into(),
        "commonmark_x-smart-subscript-superscript-fancy_lists-definition_lists\
         -fenced_divs-implicit_header_references+autolink_bare_uris"
            .into(),
        "--to".into(),
        format.into(),
        "--standalone".into(),
        "--metadata".into(),
        format!("{title_key}={title}"),
    ]
}

/// The first of the user's Pandoc arguments the export keeps for itself
/// (`--output`, `--from`, `--to`, an input file), or None.
pub fn check_pandoc_args(args: Vec<String>) -> Option<String> {
    crate::pandoc_options::owned_arg(&args).map(str::to_string)
}

/// Pandoc's extension for a single newline: a line break where the editor
/// shows one, else nothing (CommonMark joins the lines).
#[cfg(desktop)]
pub fn breaks_extension(hard_line_breaks: bool) -> &'static str {
    if hard_line_breaks {
        "+hard_line_breaks"
    } else {
        ""
    }
}

/// The Word template to hand Pandoc: one since moved or deleted leaves
/// Pandoc's own styles.
#[cfg(desktop)]
pub fn usable_reference_doc(path: Option<String>) -> Option<String> {
    path.filter(|p| Path::new(p).is_file())
}

/// Converts the document text to `format` via a user-installed pandoc, through
/// stdin; --resource-path lets relative images resolve. The user's arguments
/// come first, so the export's own win; none is passed through a shell.
#[cfg(desktop)]
#[allow(clippy::too_many_arguments)]
pub async fn export_via_pandoc(
    pandoc_path: String,
    markdown: String,
    output_path: String,
    format: String,
    resource_dir: Option<String>,
    title: String,
    reference_doc: Option<String>,
    options: crate::pandoc_options::PandocOptions,
) -> Result<(), String> {
    files::runtime::spawn_blocking(move || {
        // Only a Pandoc found where detect_pandoc looks: the page names
        // which, never a program of its own.
        if !pandoc_places().any(|c| c.to_string_lossy() == pandoc_path) {
            return Err(format!("{pandoc_path} isn't a Pandoc Textus found."));
        }
        if let Some(arg) = crate::pandoc_options::owned_arg(&options.extra_args) {
            return Err(format!("The Pandoc argument {arg} is set by Textus."));
        }
        let mut args = pandoc_args(&format, &title);
        args[1].push_str(breaks_extension(options.hard_line_breaks));
        let filter = crate::pandoc_options::lua_filter().map_err(|e| e.to_string())?;
        let mut cmd = files::spawn::quiet_command(&pandoc_path);
        cmd.arg("--lua-filter")
            .arg(filter.path())
            .args(&options.extra_args)
            .args(args)
            .args(crate::pandoc_options::settings_args(&options))
            .arg("--output")
            .arg(&output_path)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        if let Some(dir) = &resource_dir {
            cmd.arg("--resource-path").arg(dir);
            cmd.current_dir(dir);
        }
        if let Some(doc) = usable_reference_doc(reference_doc) {
            cmd.arg("--reference-doc").arg(doc);
        }
        let mut child = cmd.spawn().map_err(|e| e.to_string())?;
        // Pandoc may stop reading early (a bad argument): its own message
        // then says why, not the broken pipe the write sees.
        let written = child
            .stdin
            .take()
            .ok_or_else(|| "failed to open pandoc stdin".to_string())?
            .write_all(markdown.as_bytes());
        let output = child.wait_with_output().map_err(|e| e.to_string())?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        written.map_err(|e| e.to_string())?;
        if format == "odt" {
            crate::odt_tables::line_table_cells(Path::new(&output_path))
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(all(test, desktop))]
#[path = "pandoc_tests.rs"]
mod tests;
