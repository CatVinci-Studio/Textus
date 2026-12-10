//! Where `textus export` saves: the export's save dialog answers with it
//! instead of asking, once, and the saved file isn't shown in a file
//! manager (the terminal prints where it went).

use std::sync::Mutex;

/// The target, and whether the export has taken it.
static TARGET: Mutex<Option<(String, bool)>> = Mutex::new(None);

fn target() -> std::sync::MutexGuard<'static, Option<(String, bool)>> {
    TARGET.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn set(to: Option<String>) {
    *target() = to.map(|t| (t, false));
}

pub fn taken() -> bool {
    target().as_ref().is_some_and(|(_, taken)| *taken)
}

/// The target of a `textus export` waiting for its save dialog, taken once.
pub fn take() -> Option<String> {
    match target().as_mut() {
        Some((path, taken)) if !*taken => {
            *taken = true;
            Some(path.clone())
        }
        _ => None,
    }
}

/// Shows the exported file in the file manager, as visible feedback for
/// the export - unless `textus export` asked for it.
pub fn reveal(path: &str) -> Result<(), String> {
    let from_terminal = target().as_ref().is_some_and(|(to, _)| to == path);
    if from_terminal {
        return Ok(());
    }
    files::host::reveal(path)
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_terminal_export_takes_its_target_once_and_shows_no_folder() {
        super::set(Some("/tmp/out.pdf".into()));
        assert!(!super::taken());
        assert_eq!(super::take().as_deref(), Some("/tmp/out.pdf"));
        assert!(super::taken() && super::take().is_none());
        // Its own file is not shown; another's is asked of the host (none here).
        assert!(super::reveal("/tmp/out.pdf").is_ok());
        assert!(super::reveal("/tmp/other.pdf").is_err());
        super::set(None);
    }
}
