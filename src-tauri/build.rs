/// The plugins that come with the app (builtin-plugins/<id>/), their files
/// in the binary: a resource folder is read differently on each system, an
/// Android one not as files at all. src/plugins/builtin.rs installs them.
fn embed_builtin_plugins() {
    fn files(dir: &std::path::Path, out: &mut Vec<std::path::PathBuf>) {
        let mut entries: Vec<_> = std::fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
            .collect();
        entries.sort();
        for path in entries {
            if path.is_dir() {
                files(&path, out);
            } else {
                out.push(path);
            }
        }
    }
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("builtin-plugins");
    println!("cargo:rerun-if-changed={}", root.display());
    let mut ids: Vec<_> = std::fs::read_dir(&root)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    ids.sort();
    let mut code = String::from(
        "/// A file of a plugin: its path in the plugin and its bytes.\n\
         type BuiltinFile = (&'static str, &'static [u8]);\n\
         pub(super) static BUILTIN: &[(&str, &[BuiltinFile])] = &[\n",
    );
    for dir in ids {
        let id = dir.file_name().unwrap().to_string_lossy().to_string();
        let mut all = Vec::new();
        files(&dir, &mut all);
        code.push_str(&format!("    ({id:?}, &[\n"));
        for file in all {
            let rel = file
                .strip_prefix(&dir)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/");
            code.push_str(&format!(
                "        ({rel:?}, include_bytes!({:?})),\n",
                file.to_string_lossy()
            ));
        }
        code.push_str("    ]),\n");
    }
    code.push_str("];\n");
    let out = std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("builtin_plugins.rs");
    std::fs::write(out, code).expect("builtin_plugins.rs");
}

fn main() {
    embed_builtin_plugins();
    // src/distribution.rs reads this with option_env!. Without this line a
    // cached build would keep the channel of whichever build ran first.
    println!("cargo:rerun-if-env-changed=TEXTUS_DISTRIBUTION");

    // tauri-build embeds its application manifest (Common Controls 6, which
    // the dialogs and the tray need) in the app only. The test binaries
    // link the same Windows APIs, and without it exit at start with
    // STATUS_ENTRYPOINT_NOT_FOUND - so the same manifest, tauri-build's
    // default, goes into every binary this crate links.
    let windows_msvc = std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    if !windows_msvc {
        tauri_build::build();
        return;
    }
    let manifest =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("windows-app-manifest.xml");
    println!("cargo:rerun-if-changed={}", manifest.display());
    println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
    println!("cargo:rustc-link-arg=/MANIFESTINPUT:{}", manifest.display());
    let windows = tauri_build::WindowsAttributes::new_without_app_manifest();
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows))
        .expect("tauri-build");
}
