// `desktop` and `mobile`, as Tauri's build script sets them for the app's
// own crate: this one is built without Tauri.
fn main() {
    println!("cargo:rustc-check-cfg=cfg(desktop)");
    println!("cargo:rustc-check-cfg=cfg(mobile)");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let mobile = os == "ios" || os == "android";
    println!(
        "cargo:rustc-cfg={}",
        if mobile { "mobile" } else { "desktop" }
    );
    app_version();
}

/// `TEXTUS_VERSION`: the app's version, from its own Cargo.toml (the one
/// file of the five a release bumps that Rust reads). A library's own
/// CARGO_PKG_VERSION is the library's, 0.1.0: read as the app's, every
/// plugin was "made for another Textus" (1.5.0-rc.2).
fn app_version() {
    let dir = std::env::var("CARGO_MANIFEST_DIR").expect("cargo sets it");
    let manifest = std::path::Path::new(&dir).join("../../Cargo.toml");
    println!("cargo:rerun-if-changed={}", manifest.display());
    let text = std::fs::read_to_string(&manifest).expect("the app's Cargo.toml");
    let package = text
        .split("[package]")
        .nth(1)
        .expect("the app's Cargo.toml has a [package] table");
    let version = package
        .lines()
        .take_while(|line| !line.trim_start().starts_with('['))
        .find_map(|line| {
            let value = line.trim().strip_prefix("version")?.trim_start();
            Some(
                value
                    .strip_prefix('=')?
                    .trim()
                    .trim_matches('"')
                    .to_string(),
            )
        })
        .expect("the app's [package] has a version");
    println!("cargo:rustc-env=TEXTUS_VERSION={version}");
}
