//! Help > Report a Problem: what Textus runs on, and sending the report.

use serde::Serialize;

#[derive(Serialize)]
#[cfg_attr(test, derive(specta::Type))]
pub struct SystemInfo {
    /// The system and its version: "macOS 26.1", "Windows 11 24H2 (26100)".
    pub os: String,
    pub arch: String,
    /// The webview's own version: WebKit's, WebView2's or WebKitGTK's.
    pub webview: String,
}

#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn system_info() -> SystemInfo {
    SystemInfo {
        os: os_version(),
        arch: std::env::consts::ARCH.to_string(),
        webview: tauri::webview_version().unwrap_or_default(),
    }
}

pub(crate) use ::ai::problem_report::{ProblemReport, SentReport};

/// Files `report`. sendLimit when this computer has sent its share today;
/// otherwise the connection's or the service's error.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn send_problem_report(report: ProblemReport) -> Result<SentReport, String> {
    ::ai::problem_report::send(report).await
}

#[cfg(target_os = "macos")]
fn os_version() -> String {
    use objc2_foundation::NSProcessInfo;
    // "Version 26.1 (Build 25B78)".
    let version = NSProcessInfo::processInfo()
        .operatingSystemVersionString()
        .to_string();
    format!("macOS {}", version.trim_start_matches("Version "))
}

#[cfg(windows)]
fn current_version() -> Option<windows_registry::Key> {
    windows_registry::LOCAL_MACHINE
        .open(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
        .ok()
}

/// Windows 10, not 11: Windows 11 still names itself Windows 10 in the
/// registry; its builds start at 22000.
#[cfg(windows)]
pub fn is_windows_10() -> bool {
    current_version()
        .and_then(|key| key.get_string("CurrentBuild").ok())
        .and_then(|build| build.parse::<u32>().ok())
        .is_some_and(|build| build < 22000)
}

#[cfg(windows)]
fn os_version() -> String {
    let Some(key) = current_version() else {
        return "Windows".into();
    };
    let build = key.get_string("CurrentBuild").unwrap_or_default();
    let release = key.get_string("DisplayVersion").unwrap_or_default();
    let name = if build.parse::<u32>().unwrap_or(0) >= 22000 {
        "Windows 11"
    } else {
        "Windows 10"
    };
    format!("{name} {release} ({build})")
}

#[cfg(target_os = "linux")]
fn os_version() -> String {
    let release = std::fs::read_to_string("/etc/os-release").unwrap_or_default();
    let name = release
        .lines()
        .find_map(|line| line.strip_prefix("PRETTY_NAME="))
        .map(|name| name.trim_matches('"').to_string())
        .unwrap_or_else(|| "Linux".into());
    match std::env::var("XDG_CURRENT_DESKTOP") {
        Ok(desktop) if !desktop.is_empty() => format!("{name} {desktop}"),
        _ => name,
    }
}

#[cfg(target_os = "ios")]
fn os_version() -> String {
    "iOS".into()
}

#[cfg(target_os = "android")]
fn os_version() -> String {
    "Android".into()
}
