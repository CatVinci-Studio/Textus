//! What each window follows, and when it looks again: the window says
//! what it follows in one call holding the whole set, and that it came
//! back to the front.

use super::{poll, send, DiskChanged, Hub, Kind, Place, State, Want};
use crate::locks::locked;
use std::collections::{BTreeSet, HashSet};
use std::path::PathBuf;
use tauri::Manager;

/// Follows `dirs` (the tree's open folders), `files` (the tabs' files, of
/// them `shown` those whose tabs are in front) and `trees` (the window's
/// open folder, whole: what indexes it) for this window, in place of what
/// it followed before; none stops. `visible`: the window is on screen.
/// The window sends one call at a time (`src/platform/disk-changes.ts`),
/// so the last one is the set it wants. Where something can't be watched
/// it is polled here while in sight: the window keeps no timer. Off the
/// async runtime: finding where a path really is can wait on a slow share.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn disk_follow(
    window: tauri::WebviewWindow,
    dirs: Vec<String>,
    files: Vec<String>,
    trees: Vec<String>,
    shown: Vec<String>,
    visible: bool,
) -> Result<(), String> {
    let app = window.app_handle().clone();
    let label = window.label().to_string();
    let want = Want {
        dirs: dirs.into_iter().collect(),
        files: files.into_iter().collect(),
        trees: trees.into_iter().collect(),
        shown: shown.into_iter().collect(),
        visible,
    };
    tauri::async_runtime::spawn_blocking(move || follow(&app, &label, want))
        .await
        .map_err(|e| e.to_string())
}

fn follow(app: &tauri::AppHandle, label: &str, want: Want) {
    let Some(hub) = app.try_state::<Hub>() else {
        return;
    };
    // Each new path's place, looked up without holding the hub.
    let new: Vec<String> = {
        let state = locked(&hub.0);
        want.dirs
            .iter()
            .chain(want.files.iter())
            .chain(want.trees.iter())
            .filter(|p| !state.places.contains_key(*p))
            .cloned()
            .collect()
    };
    let found: Vec<(String, Place)> = new
        .into_iter()
        .filter_map(|given| Place::of(&given).map(|place| (given, place)))
        .collect();
    let mut state = locked(&hub.0);
    // Asked under the hub, as `window_gone` holds it: a window destroyed
    // meanwhile would keep a set nothing ends.
    if app.get_webview_window(label).is_none() {
        return;
    }
    state.places.extend(found);
    let looks = state.want(label, want);
    drop(state);
    // Looked at as the poll looks, so a drive that doesn't answer holds
    // one thread for the path, never this call.
    poll::look_at(looks);
}

impl State {
    /// The window `label` wants `want` from now on. What to look at now:
    /// what is new (where it stands is where its changes are told from),
    /// and what is polled and just came into sight.
    pub(super) fn want(&mut self, label: &str, want: Want) -> Vec<(PathBuf, Kind)> {
        let watched_before: HashSet<(PathBuf, Kind)> = self.watched_in_sight().collect();
        if want == Want::default() {
            self.wants.remove(label);
        } else {
            self.wants.insert(label.to_string(), want);
        }
        self.refollow();
        let unseen = self
            .followed
            .iter()
            .filter(|((_, kind), f)| *kind != Kind::Tree && f.seen.is_none())
            .map(|(key, _)| key.clone());
        let came: Vec<(PathBuf, Kind)> = self
            .watched_in_sight()
            .filter(|key| !watched_before.contains(key))
            .collect();
        let mut looks: Vec<(PathBuf, Kind)> = unseen.chain(came).collect();
        looks.sort_by(|a, b| a.0.cmp(&b.0));
        looks.dedup();
        looks
    }

    /// What the poll looks at: polled, and in sight.
    pub(super) fn watched_in_sight(&self) -> impl Iterator<Item = (PathBuf, Kind)> + '_ {
        self.followed
            .iter()
            .filter(|((_, kind), f)| *kind != Kind::Tree && f.polled && f.in_sight)
            .map(|(key, _)| key.clone())
    }
}

/// The window came back to the front, from another app whose changes no
/// watcher reported where nothing watches: above the folders followed (an
/// ignore file there), under an open folder the system doesn't report
/// whole. What the caches keep of those is let go, the window hears of its
/// trees, and what it polls is looked at now. What the system reports
/// stays as it is.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn disk_window_back(window: tauri::WebviewWindow) -> Result<(), String> {
    let app = window.app_handle().clone();
    let label = window.label().to_string();
    let Some(hub) = app.try_state::<Hub>() else {
        return Ok(());
    };
    let (reported, trees, looks) = {
        let state = locked(&hub.0);
        let Some(want) = state.wants.get(&label) else {
            return Ok(());
        };
        let trees = |polled: bool| {
            state
                .followed
                .iter()
                .filter(move |((_, kind), f)| *kind == Kind::Tree && f.polled == polled)
        };
        let reported: Vec<PathBuf> = trees(false).map(|((at, _), _)| at.clone()).collect();
        let told: Vec<String> = trees(true)
            .flat_map(|(_, f)| f.given.iter().filter(|g| want.trees.contains(*g)).cloned())
            .collect();
        let mine: BTreeSet<&String> = want.dirs.iter().chain(want.shown.iter()).collect();
        let looks: Vec<(PathBuf, Kind)> = state
            .watched_in_sight()
            .filter(|key| state.followed[key].given.iter().any(|g| mine.contains(g)))
            .collect();
        (reported, told, looks)
    };
    crate::disk::caches::unreported(&reported);
    poll::look_at(looks);
    send(DiskChanged {
        trees,
        ..DiskChanged::default()
    });
    Ok(())
}

/// A window closed: what it followed is let go.
#[cfg(desktop)]
pub(crate) fn window_gone(app: &tauri::AppHandle, label: &str) {
    if let Some(hub) = app.try_state::<Hub>() {
        let mut state = locked(&hub.0);
        if state.wants.remove(label).is_some() {
            state.refollow();
        }
    }
}
