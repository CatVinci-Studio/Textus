//! The in-app update check on the chosen channel. Beta reads our bucket's
//! manifest (GitHub's `releases/latest` skips pre-releases), then stable. Only
//! newer versions are offered, except on an explicit `back_to_stable`.

use semver::Version;
use serde::Serialize;
use tauri::{Manager, Runtime, Url, Webview};
use tauri_plugin_updater::UpdaterExt;

/// Where the beta channel's manifest lives; the release workflow uploads it.
pub const BETA_MANIFEST_URL: &str = "https://textus.md/download/textus-beta.json";

/// The endpoints to ask, in order, for `channel` ("stable" or "beta"; an
/// unknown value is stable). `configured` is tauri.conf.json's list.
pub fn endpoints_for(channel: &str, configured: &[Url]) -> Vec<Url> {
    let mut endpoints = Vec::new();
    if channel == "beta" {
        endpoints.push(Url::parse(BETA_MANIFEST_URL).expect("valid beta manifest URL"));
    }
    endpoints.extend(configured.iter().cloned());
    endpoints
}

/// Whether `remote` is an update for `current`. Only ever forward: a stable
/// manifest older than the installed release candidate is not offered.
pub fn is_update(current: &Version, remote: &Version) -> bool {
    remote > current
}

/// Whether `remote` takes a beta install back to stable: `current` is a
/// pre-release and `remote` a release, of any version. A stable install is
/// never taken anywhere this way.
pub fn is_back_to_stable(current: &Version, remote: &Version) -> bool {
    !current.pre.is_empty() && remote.pre.is_empty()
}

/// The manifest key an .rpm install updates from: `linux-x86_64-rpm` or
/// `linux-aarch64-rpm`, matching the plugin's use of `std::env::consts::ARCH`.
fn rpm_platform() -> String {
    format!("linux-{}-rpm", std::env::consts::ARCH)
}

/// Whether a release can update this install. Release candidates have no .rpm
/// (RPM versions can't contain '-'), and the plugin would hand an .rpm install the AppImage.
fn serves_install(release: &tauri_plugin_updater::RemoteRelease, rpm_install: bool) -> bool {
    !rpm_install || release.download_url(&rpm_platform()).is_ok()
}

fn is_rpm_install() -> bool {
    cfg!(target_os = "linux")
        && tauri::utils::platform::bundle_type() == Some(tauri::utils::config::BundleType::Rpm)
}

/// The plugin's own check answer (its `Metadata`), which the JS `Update` class
/// is built from.
#[derive(Serialize)]
#[cfg_attr(test, derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct UpdateMetadata {
    rid: tauri::ResourceId,
    current_version: String,
    version: String,
    date: Option<String>,
    body: Option<String>,
    raw_json: serde_json::Value,
}

fn configured_endpoints<R: Runtime>(webview: &Webview<R>) -> Vec<Url> {
    webview
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|updater| updater.get("endpoints"))
        .and_then(|list| list.as_array())
        .map(|list| {
            list.iter()
                .filter_map(|url| url.as_str().and_then(|url| Url::parse(url).ok()))
                .collect()
        })
        .unwrap_or_default()
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn check_for_update<R: Runtime>(
    webview: Webview<R>,
    channel: String,
    back_to_stable: bool,
) -> Result<Option<UpdateMetadata>, String> {
    // Going back reads the stable manifest only.
    let channel = if back_to_stable {
        "stable".to_string()
    } else {
        channel
    };
    let endpoints = endpoints_for(&channel, &configured_endpoints(&webview));
    let rpm_install = is_rpm_install();
    let mut builder = webview.updater_builder();
    // Through the app's proxy, as every other request goes; with none set,
    // direct, not through one in the environment.
    builder = match aicompat::http::proxy_url().and_then(|p| p.parse().ok()) {
        Some(proxy) => builder.proxy(proxy),
        None => builder.no_proxy(),
    };
    let updater = builder
        .endpoints(endpoints)
        .map_err(|e| e.to_string())?
        .version_comparator(move |current, remote| {
            let wanted = if back_to_stable {
                is_back_to_stable(&current, &remote.version)
            } else {
                is_update(&current, &remote.version)
            };
            wanted && serves_install(&remote, rpm_install)
        })
        .build()
        .map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    Ok(Some(UpdateMetadata {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        date: update
            .raw_json
            .get("pub_date")
            .and_then(|d| d.as_str())
            .map(str::to_owned),
        body: update.body.clone(),
        raw_json: update.raw_json.clone(),
        rid: webview.resources_table().add(update),
    }))
}

/// Just before the relaunch that applies an update: gives up the single-instance
/// claim, which the plugin only drops on a clean exit, or the new process would
/// hand its launch to this dying one. Windows and Linux only.
pub fn release_instance<R: Runtime>(app: tauri::AppHandle<R>) {
    #[cfg(any(windows, target_os = "linux"))]
    tauri_plugin_single_instance::destroy(&app);
    #[cfg(not(any(windows, target_os = "linux")))]
    let _ = app;
}

/// Set once an update is installed: the app starts again after the quit.
#[cfg(desktop)]
static RELAUNCH: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// After an update is installed: every window closes as at Quit (an unsaved
/// document asks, or is kept as a draft), then the new version starts.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn quit_and_relaunch(app: tauri::AppHandle) {
    note_exit(&app, "update installed: quitting to relaunch");
    RELAUNCH.store(true, std::sync::atomic::Ordering::SeqCst);
    crate::menu::quit(&app);
}

/// A window's prompt cancelled the quit: no relaunch either.
#[cfg(desktop)]
pub fn cancel_relaunch() {
    RELAUNCH.store(false, std::sync::atomic::Ordering::SeqCst);
    if let Ok(mut pending) = PENDING_INSTALL.lock() {
        *pending = None;
    }
}

/// An update downloaded and waiting for the quit to end: Windows installs by
/// ending the app at once, so it runs once every window has closed.
#[cfg(desktop)]
static PENDING_INSTALL: std::sync::Mutex<
    Option<(std::sync::Arc<tauri_plugin_updater::Update>, Vec<u8>)>,
> = std::sync::Mutex::new(None);

/// The end of a quit: exit, or install and start the new version.
#[cfg(desktop)]
pub fn exit_app(app: &tauri::AppHandle) {
    let relaunch = RELAUNCH.load(std::sync::atomic::Ordering::SeqCst);
    note_exit(
        app,
        if relaunch {
            "quit: relaunching"
        } else {
            "quit: exiting"
        },
    );
    if relaunch {
        // A restart, or the installer, ends this process without Exit's own
        // writes: they're made here.
        crate::settings::flush_all();
        crate::agents::stop_all();
        release_instance(app.clone());
        let pending = PENDING_INSTALL.lock().ok().and_then(|mut p| p.take());
        if let Some((update, bytes)) = pending {
            note_exit(app, "installing the downloaded update");
            // The installer ends this process and starts the new version.
            #[cfg(target_os = "macos")]
            let installed = super::mac_update::install(&update, &bytes);
            #[cfg(not(target_os = "macos"))]
            let installed = update.install(bytes).map_err(|e| e.to_string());
            if let Err(e) = installed {
                note_exit(app, &format!("update install failed: {e}"));
            }
        }
        note_exit(app, "restarting");
        app.restart();
    }
    app.exit(0);
}

/// One line of what the end of a quit did, in the app's log folder
/// (`exit.log`, its last 32 KiB kept): an update that doesn't come back
/// after its relaunch says there where it stopped.
#[cfg(desktop)]
pub(crate) fn note_exit(app: &tauri::AppHandle, what: &str) {
    use tauri::Manager;
    if let Ok(dir) = app.path().app_log_dir() {
        write_exit_line(&dir, &app.package_info().version.to_string(), what);
    }
}

#[cfg(desktop)]
fn write_exit_line(dir: &std::path::Path, version: &str, what: &str) {
    use std::io::Write;
    let _ = std::fs::create_dir_all(dir);
    let path = dir.join("exit.log");
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > 32 * 1024) {
        let kept = std::fs::read(&path).unwrap_or_default();
        let _ = std::fs::write(&path, &kept[kept.len().saturating_sub(16 * 1024)..]);
    }
    let at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
    {
        let _ = writeln!(file, "{at} {version} {what}");
    }
}

/// A panic says where it happened in `exit.log` before it goes on as it
/// would. One on the main thread ends the app with every window and leaves
/// no crash report: the event loop catches it and unwinds out of `run`.
#[cfg(desktop)]
pub(crate) fn record_panics(app: &tauri::AppHandle) {
    use tauri::Manager;
    if let Ok(dir) = app.path().app_log_dir() {
        record_panics_in(dir, app.package_info().version.to_string());
    }
}

#[cfg(desktop)]
fn record_panics_in(dir: std::path::PathBuf, version: String) {
    let before = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let thread = std::thread::current();
        let line = format!(
            "panic on {}: {}",
            thread.name().unwrap_or("a thread"),
            info.to_string().replace('\n', " ")
        );
        write_exit_line(&dir, &version, &line);
        before(info);
    }));
}

/// Windows and macOS: downloads `rid`'s update, then every window closes as
/// at Quit (an unsaved document asks, or is kept as a draft) before it
/// installs. On macOS into the bundle in place (mac_update.rs).
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn install_after_quit<R: Runtime>(
    app: tauri::AppHandle,
    webview: Webview<R>,
    rid: tauri::ResourceId,
) -> Result<(), String> {
    let update = webview
        .resources_table()
        .get::<tauri_plugin_updater::Update>(rid)
        .map_err(|e| e.to_string())?;
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    if let Ok(mut pending) = PENDING_INSTALL.lock() {
        *pending = Some((update, bytes));
    }
    quit_and_relaunch(app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stable() -> Vec<Url> {
        vec![Url::parse(
            "https://github.com/CatVinci-Studio/Textus/releases/latest/download/textus-latest.json",
        )
        .unwrap()]
    }

    fn v(s: &str) -> Version {
        Version::parse(s).unwrap()
    }

    #[test]
    fn stable_reads_only_the_configured_endpoint() {
        assert_eq!(endpoints_for("stable", &stable()), stable());
    }

    #[test]
    fn an_unknown_channel_is_stable() {
        assert_eq!(endpoints_for("nightly", &stable()), stable());
        assert_eq!(endpoints_for("", &stable()), stable());
    }

    #[test]
    fn beta_reads_the_beta_manifest_then_falls_back_to_stable() {
        let endpoints = endpoints_for("beta", &stable());
        assert_eq!(endpoints[0].as_str(), BETA_MANIFEST_URL);
        assert_eq!(&endpoints[1..], stable().as_slice());
    }

    #[test]
    fn beta_never_names_the_old_apps_manifest() {
        for url in endpoints_for("beta", &stable()) {
            assert_ne!(
                url.path_segments().unwrap().next_back(),
                Some("latest.json")
            );
        }
    }

    #[test]
    fn a_release_candidate_updates_to_its_stable_release() {
        assert!(is_update(&v("1.0.5-rc.2"), &v("1.0.5")));
        assert!(is_update(&v("1.0.5-rc.1"), &v("1.0.5-rc.2")));
        assert!(is_update(&v("1.0.4"), &v("1.0.5-rc.1")));
    }

    #[test]
    fn a_beta_goes_back_to_the_stable_release_only_when_asked() {
        // Not by the ordinary check: a stable older than the beta.
        assert!(!is_update(&v("1.3.0-beta.1"), &v("1.2.1")));
        assert!(is_back_to_stable(&v("1.3.0-beta.1"), &v("1.2.1")));
        // Nor to another beta, nor from a stable install.
        assert!(!is_back_to_stable(&v("1.3.0-beta.1"), &v("1.3.0-beta.2")));
        assert!(!is_back_to_stable(&v("1.2.1"), &v("1.2.0")));
    }

    fn release(platforms: &[&str]) -> tauri_plugin_updater::RemoteRelease {
        let platforms: serde_json::Map<_, _> = platforms
            .iter()
            .map(|key| {
                (
                    key.to_string(),
                    serde_json::json!({ "url": "https://example.com/a", "signature": "s" }),
                )
            })
            .collect();
        serde_json::from_value(serde_json::json!({
            "version": "1.0.5-rc.1",
            "platforms": platforms,
        }))
        .unwrap()
    }

    #[test]
    fn an_rpm_install_waits_for_a_release_with_an_rpm() {
        // A release candidate: AppImage and .deb only.
        let rc = release(&[
            "linux-x86_64",
            "linux-x86_64-appimage",
            "linux-x86_64-deb",
            "linux-aarch64",
            "linux-aarch64-appimage",
            "linux-aarch64-deb",
        ]);
        assert!(!serves_install(&rc, true));
        assert!(serves_install(&rc, false));
        let stable = release(&[
            "linux-x86_64",
            "linux-x86_64-rpm",
            "linux-aarch64",
            "linux-aarch64-rpm",
        ]);
        assert!(serves_install(&stable, true));
    }

    #[test]
    fn an_rpm_install_looks_for_its_own_architecture() {
        let other = if cfg!(target_arch = "aarch64") {
            "linux-x86_64-rpm"
        } else {
            "linux-aarch64-rpm"
        };
        assert!(!serves_install(&release(&[other]), true));
        assert!(serves_install(&release(&[&rpm_platform()]), true));
    }

    #[test]
    fn switching_back_to_stable_never_downgrades() {
        // On a release candidate, the stable manifest still names the older version.
        assert!(!is_update(&v("1.0.5-rc.2"), &v("1.0.4")));
        assert!(!is_update(&v("1.0.5"), &v("1.0.5")));
        assert!(!is_update(&v("1.0.5"), &v("1.0.5-rc.2")));
    }

    #[cfg(desktop)]
    #[test]
    fn a_panic_is_written_to_the_exit_log_with_where_it_happened() {
        let dir = tempfile::tempdir().unwrap();
        record_panics_in(dir.path().to_path_buf(), "9.9.9".into());
        let caught = std::panic::catch_unwind(|| panic!("the window map\nis gone"));
        let _ = std::panic::take_hook();
        assert!(caught.is_err());
        let log = std::fs::read_to_string(dir.path().join("exit.log")).unwrap();
        let line = log
            .lines()
            .find(|line| line.contains("the window map is gone"))
            .expect("the panic's line");
        assert!(line.contains(" 9.9.9 panic on "), "{line}");
        assert!(line.contains("update.rs"), "{line}");
    }
}
