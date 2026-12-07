/// The plugins that come with the app (builtin-plugins/<id>/), their files
/// in the binary: a resource folder is read differently on each system, an
/// Android one not as files at all. src/builtin.rs installs them.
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
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../builtin-plugins");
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
         pub static BUILTIN: &[(&str, &[BuiltinFile])] = &[\n",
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

// `desktop` and `mobile`, as Tauri's build script sets them for the app's
// own crate: this one is built without Tauri.
fn main() {
    embed_builtin_plugins();
    println!("cargo:rustc-check-cfg=cfg(desktop)");
    println!("cargo:rustc-check-cfg=cfg(mobile)");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let mobile = os == "ios" || os == "android";
    println!(
        "cargo:rustc-cfg={}",
        if mobile { "mobile" } else { "desktop" }
    );
}
