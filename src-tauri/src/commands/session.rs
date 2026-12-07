use serde::{Deserialize, Serialize};
// The session file and the windows' map: the desktop's alone.
#[cfg(desktop)]
use {
    crate::app_dirs::AppDirs,
    std::collections::{HashMap, HashSet},
    std::fs,
    std::path::PathBuf,
    std::sync::atomic::{AtomicBool, Ordering},
    std::sync::Mutex,
    tauri::{AppHandle, Manager},
};

/// One window as the next launch brings it back: its documents' paths, how
/// its islands were laid out and each document's own zoom (the frontend's
/// own shape, by path: app/islands/window-session.ts), and the folder it
/// had open. Untitled tabs are not kept.
#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
#[cfg_attr(test, derive(specta::Type))]
pub struct WindowSession {
    pub paths: Vec<String>,
    #[serde(default)]
    pub layout: Option<serde_json::Value>,
    #[serde(default)]
    pub folder: Option<String>,
    /// Documents handed over as it opens (Finder, a second launch): put
    /// in front. Never written to the session file.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub opened: Vec<String>,
    /// Where the window was and how it was left. Rust's alone: kept as the
    /// window closes (`keep_frame`), never sent by the page.
    #[cfg(desktop)]
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, specta(skip))]
    pub frame: Option<crate::window_frame::Kept>,
}

impl WindowSession {
    #[cfg(any(desktop, target_os = "ios"))]
    pub fn of_paths(paths: Vec<String>) -> Self {
        Self {
            paths,
            ..Self::default()
        }
    }
}

/// Every window's session, written to disk window by window. Closing the
/// last editor window leaves the file alone, so the next launch brings it
/// back.
#[cfg(desktop)]
pub struct SessionTabsState(pub Mutex<HashMap<String, WindowSession>>);

/// Set while File > Quit is closing every window, so their Destroyed events
/// don't shrink the snapshot taken at the start.
#[cfg(desktop)]
static APP_QUITTING: AtomicBool = AtomicBool::new(false);

#[cfg(desktop)]
fn session_file(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .own_config_dir()
        .ok()
        .map(|dir| dir.join(crate::settings::file_name("session")))
}

/// The last session's windows.
#[cfg(desktop)]
pub fn read_session_windows(app: &AppHandle) -> Vec<WindowSession> {
    let Some(path) = session_file(app) else {
        return Vec::new();
    };
    let Ok(raw) = fs::read_to_string(&path) else {
        return Vec::new();
    };
    // One no version wrote: kept aside, not lost under the next write.
    if !readable_session(&raw) {
        crate::json_file::move_aside(&path);
        return Vec::new();
    }
    parse_session(&raw)
}

/// Whether `raw` is a session file this version writes.
#[cfg(desktop)]
fn readable_session(raw: &str) -> bool {
    serde_json::from_str::<Vec<WindowSession>>(raw).is_ok()
}

/// The windows' sessions in the file, those with nothing left out.
#[cfg(desktop)]
fn parse_session(raw: &str) -> Vec<WindowSession> {
    serde_json::from_str::<Vec<WindowSession>>(raw)
        .unwrap_or_default()
        .into_iter()
        .filter(kept)
        .collect()
}

/// A window worth bringing back: one with documents or a folder.
#[cfg(desktop)]
fn kept(window: &WindowSession) -> bool {
    !window.paths.is_empty() || window.folder.is_some()
}

#[cfg(desktop)]
fn write_session(app: &AppHandle, windows: &[WindowSession]) {
    let Some(path) = session_file(app) else {
        return;
    };
    if let Err(e) = crate::json_file::save(&path, windows) {
        eprintln!("textus: cannot keep the window session: {e}");
    }
}

/// The last session's windows with `paths` handed over as the app opens
/// with no window: in the window whose folder holds them all (else the
/// first), in front. With no session, one window of them alone.
#[cfg(desktop)]
pub fn with_documents(saved: Vec<WindowSession>, paths: Vec<String>) -> Vec<WindowSession> {
    let mut windows = saved;
    let holds = |window: &WindowSession| {
        window.folder.as_ref().is_some_and(|folder| {
            paths
                .iter()
                .all(|path| std::path::Path::new(path).starts_with(folder))
        })
    };
    let Some(at) = windows
        .iter()
        .position(holds)
        .or((!windows.is_empty()).then_some(0))
    else {
        return vec![WindowSession {
            opened: paths.clone(),
            ..WindowSession::of_paths(paths)
        }];
    };
    for path in &paths {
        for window in windows.iter_mut() {
            window.paths.retain(|p| p != path);
        }
        windows[at].paths.push(path.clone());
    }
    windows[at].opened = paths;
    windows
}

/// Every window's session, the main window first, each path in one window
/// only; windows left with nothing are dropped.
#[cfg(desktop)]
fn merge_windows(map: &HashMap<String, WindowSession>) -> Vec<WindowSession> {
    let mut labels: Vec<&String> = map.keys().collect();
    labels.sort_by_key(|label| (label.as_str() != "main", label.as_str()));
    let mut seen = HashSet::new();
    labels
        .into_iter()
        .map(|label| {
            let window = &map[label];
            WindowSession {
                paths: window
                    .paths
                    .iter()
                    .filter(|path| seen.insert((*path).clone()))
                    .cloned()
                    .collect(),
                ..window.clone()
            }
        })
        .filter(kept)
        .collect()
}

/// This window's session as it last told it: what a reloaded page comes
/// back to (its folder, its islands), where a first start takes what it was
/// opened with.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn window_session_current(
    window: tauri::Window,
    state: tauri::State<SessionTabsState>,
) -> Option<WindowSession> {
    crate::locks::locked(&state.0).get(window.label()).cloned()
}

/// This window's session as it now stands.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn update_window_session(
    app: AppHandle,
    window: tauri::Window,
    session: WindowSession,
    state: tauri::State<SessionTabsState>,
) {
    let merged = {
        let mut map = crate::locks::locked(&state.0);
        let session = with_kept_frame(&map, window.label(), session);
        if map.get(window.label()) == Some(&session) {
            return;
        }
        map.insert(window.label().to_string(), session);
        merge_windows(&map)
    };
    write_session(&app, &merged);
}

/// `session` as the page sent it, with the frame Rust kept for the window.
#[cfg(desktop)]
fn with_kept_frame(
    map: &HashMap<String, WindowSession>,
    label: &str,
    session: WindowSession,
) -> WindowSession {
    WindowSession {
        frame: map.get(label).and_then(|kept| kept.frame),
        ..session
    }
}

/// `frame` kept as the window `label`'s; whether that changed anything.
#[cfg(desktop)]
fn set_frame(
    map: &mut HashMap<String, WindowSession>,
    label: &str,
    frame: Option<crate::window_frame::Kept>,
) -> bool {
    match map.get_mut(label) {
        Some(window) if window.frame != frame => {
            window.frame = frame;
            true
        }
        _ => false,
    }
}

/// A closing window's frame, kept with its documents: the session file then
/// has it if this is the last window, which the next launch brings back.
#[cfg(desktop)]
pub fn keep_frame(
    app: &AppHandle,
    label: &str,
    frame: Option<crate::window_frame::Kept>,
    state: &SessionTabsState,
) {
    let merged = {
        let mut map = crate::locks::locked(&state.0);
        if !set_frame(&mut map, label, frame) {
            return;
        }
        merge_windows(&map)
    };
    write_session(app, &merged);
}

/// Every open window's frame read now, kept with its documents: as the app
/// quits, before any window closes. Read with the map unlocked, since a
/// window's state is read on the main thread, which may be waiting for it.
#[cfg(desktop)]
pub fn keep_open_frames(app: &AppHandle, state: &SessionTabsState) {
    let labels: Vec<String> = crate::locks::locked(&state.0).keys().cloned().collect();
    let frames: Vec<_> = labels
        .into_iter()
        .filter_map(|label| {
            let window = app.get_window(&label)?;
            Some((label, crate::commands::prefs::closing_frame(&window)?))
        })
        .collect();
    let merged = {
        let mut map = crate::locks::locked(&state.0);
        let mut changed = false;
        for (label, frame) in frames {
            changed |= set_frame(&mut map, &label, Some(frame));
        }
        changed.then(|| merge_windows(&map))
    };
    if let Some(windows) = merged {
        write_session(app, &windows);
    }
}

/// Captures the complete session before File > Quit starts closing windows.
#[cfg(desktop)]
pub fn begin_app_quit(app: &AppHandle, state: &SessionTabsState) {
    APP_QUITTING.store(true, Ordering::SeqCst);
    if let Some(windows) = quit_snapshot(&crate::locks::locked(&state.0)) {
        write_session(app, &windows);
    }
}

/// What File > Quit writes before it closes the windows. `None` with no editor
/// window open (macOS): the file already holds the last window's session.
#[cfg(desktop)]
fn quit_snapshot(map: &HashMap<String, WindowSession>) -> Option<Vec<WindowSession>> {
    (!map.is_empty()).then(|| merge_windows(map))
}

#[cfg(desktop)]
pub fn app_quitting() -> bool {
    APP_QUITTING.load(Ordering::SeqCst)
}

/// A dirty-window prompt cancelled File > Quit after other windows closed:
/// resume ordinary bookkeeping and persist only the windows still alive.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn cancel_session_quit(app: AppHandle, state: tauri::State<SessionTabsState>) {
    APP_QUITTING.store(false, Ordering::SeqCst);
    #[cfg(desktop)]
    {
        super::update::note_exit(&app, "quit cancelled by a window's prompt");
        super::update::cancel_relaunch();
    }
    let windows = merge_windows(&crate::locks::locked(&state.0));
    write_session(&app, &windows);
}

/// Removes a destroyed editor from the live map and returns the session
/// that should replace the disk snapshot. `None` keeps the snapshot: the
/// window never reported, the app is quitting, or this was the last editor
/// window.
#[cfg(desktop)]
fn remove_window(
    map: &mut HashMap<String, WindowSession>,
    label: &str,
    app_quitting: bool,
) -> Option<Vec<WindowSession>> {
    map.remove(label)?;
    if app_quitting || map.is_empty() {
        None
    } else {
        Some(merge_windows(map))
    }
}

#[cfg(desktop)]
pub fn forget_window(app: &AppHandle, label: &str, state: &SessionTabsState) {
    let merged = {
        let mut map = crate::locks::locked(&state.0);
        remove_window(&mut map, label, APP_QUITTING.load(Ordering::SeqCst))
    };
    if let Some(windows) = merged {
        write_session(app, &windows);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn windows(entries: &[(&str, &[&str])]) -> HashMap<String, WindowSession> {
        entries
            .iter()
            .map(|(label, paths)| {
                (
                    (*label).to_string(),
                    WindowSession::of_paths(paths.iter().map(|p| (*p).to_string()).collect()),
                )
            })
            .collect()
    }

    fn of(paths: &[&str]) -> WindowSession {
        WindowSession::of_paths(paths.iter().map(|p| (*p).to_string()).collect())
    }

    #[test]
    fn a_document_opened_with_no_window_joins_the_last_session() {
        let saved = vec![
            of(&["/a/one.md"]),
            WindowSession {
                folder: Some("/notes".into()),
                ..of(&["/notes/x.md", "/notes/y.md"])
            },
        ];
        let windows = with_documents(saved, vec!["/notes/y.md".into()]);
        assert_eq!(windows[0], of(&["/a/one.md"]));
        assert_eq!(windows[1].paths, ["/notes/x.md", "/notes/y.md"]);
        assert_eq!(windows[1].opened, ["/notes/y.md"]);
        assert_eq!(windows[1].folder.as_deref(), Some("/notes"));
        // Outside every folder: the first window; with no session, its own.
        let windows = with_documents(windows, vec!["/b/two.md".into()]);
        assert_eq!(windows[0].opened, ["/b/two.md"]);
        assert_eq!(
            with_documents(Vec::new(), vec!["/b/two.md".into()])[0].opened,
            ["/b/two.md"]
        );
    }

    #[test]
    fn closing_the_last_window_keeps_its_session_for_the_next_launch() {
        // Windows/Linux exit with it; macOS keeps running windowless. Either
        // way the documents it had open are what comes back.
        let mut map = windows(&[("main", &["one.md"])]);
        assert_eq!(remove_window(&mut map, "main", false), None);
        assert!(map.is_empty());
    }

    #[test]
    fn quitting_from_the_menu_bar_with_no_window_keeps_the_last_session() {
        assert_eq!(quit_snapshot(&HashMap::new()), None);
        assert_eq!(
            quit_snapshot(&windows(&[("main", &["one.md"]), ("window-1", &[])])),
            Some(vec![of(&["one.md"])])
        );
    }

    #[test]
    fn closing_one_of_multiple_windows_persists_the_remainder() {
        let mut map = windows(&[("main", &["one.md"]), ("window-1", &["two.md"])]);
        assert_eq!(
            remove_window(&mut map, "main", false),
            Some(vec![of(&["two.md"])])
        );
    }

    #[test]
    fn app_quit_never_shrinks_the_captured_snapshot() {
        let mut map = windows(&[("main", &["one.md"]), ("window-1", &["two.md"])]);
        assert_eq!(remove_window(&mut map, "main", true), None);
        assert_eq!(remove_window(&mut map, "window-1", true), None);
    }

    #[test]
    fn each_window_keeps_its_own_documents_layout_and_folder() {
        let mut map = windows(&[("window-2", &["three.md", "one.md"])]);
        let main = WindowSession {
            paths: vec!["one.md".into(), "two.md".into()],
            layout: Some(serde_json::json!({"direction": "row"})),
            folder: Some("/notes".into()),
            ..WindowSession::default()
        };
        map.insert("main".into(), main.clone());
        assert_eq!(merge_windows(&map), vec![main, of(&["three.md"])]);
    }

    #[test]
    fn each_window_s_frame_survives_the_page_s_updates_and_the_file() {
        let frame = crate::window_frame::Kept {
            size: (1000.0, 700.0),
            position: Some((40.0, 60.0)),
            mode: crate::window_frame::Mode::Maximized,
        };
        let mut map = windows(&[("main", &["one.md"]), ("window-2", &["two.md"])]);
        map.get_mut("window-2").unwrap().frame = Some(frame);
        // The page never sends a frame; the one Rust kept stays.
        let sent = of(&["two.md", "three.md"]);
        let session = with_kept_frame(&map, "window-2", sent);
        assert_eq!(session.frame, Some(frame));
        map.insert("window-2".into(), session);
        let written = serde_json::to_string(&merge_windows(&map)).unwrap();
        let read = parse_session(&written);
        assert_eq!(read[0].frame, None);
        assert_eq!(read[1].frame, Some(frame));
        assert!(readable_session(&written));
    }

    #[test]
    fn the_session_file_opens_without_its_empty_windows() {
        assert_eq!(
            parse_session(r#"[{"paths":[],"folder":"/n"},{"paths":[]}]"#),
            vec![WindowSession {
                folder: Some("/n".into()),
                ..WindowSession::default()
            }]
        );
        assert!(parse_session("nonsense").is_empty());
    }

    #[test]
    fn a_file_this_version_did_not_write_is_set_aside() {
        for written in [r#"[{"paths":["a.md"]}]"#, "[]"] {
            assert!(readable_session(written), "{written}");
        }
        // Broken, or as versions before 1.4 wrote it.
        for other in [r#"[{"paths":["a.md"]"#, r#"[["a.md"]]"#, r#"["a.md"]"#] {
            assert!(!readable_session(other), "{other}");
        }
    }

    #[test]
    fn unrelated_window_does_not_rewrite_the_session() {
        let mut map = windows(&[("main", &["one.md"])]);
        assert_eq!(remove_window(&mut map, "chat-main", false), None);
        assert_eq!(map.len(), 1);
    }
}
