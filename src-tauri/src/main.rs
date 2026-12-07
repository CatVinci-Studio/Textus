// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    textus_lib::prepare_portable();
    // The older WebKitGTK renderer on NVIDIA's driver only; set before any
    // thread exists, which makes set_var sound.
    #[cfg(target_os = "linux")]
    textus_lib::linux_renderer::prepare();
    // `textus help`, `textus search ...`: answered and gone before any window.
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    if let Some(code) = textus_lib::cli::entry() {
        std::process::exit(code);
    }
    textus_lib::run()
}
