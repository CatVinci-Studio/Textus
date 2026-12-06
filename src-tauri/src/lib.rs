//! The thin layer between the window and the libraries under `crates/`:
//! each command calls a library and hands the result over, nothing more.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Textus");
}
