use super::{builder, Group};
use tauri_specta::collect_commands;

pub(super) fn group() -> Group {
    (
        // Export: the save dialog, Pandoc, the native PDF.
        "export.ts",
        builder().commands(collect_commands![
            crate::commands::export::export_save_dialog,
            crate::commands::export::detect_pandoc,
            crate::commands::export::export_via_pandoc,
            crate::commands::export::check_pandoc_args,
            crate::commands::export::export_pdf_native,
            crate::commands::export::open_pandoc_install_page,
            crate::commands::export::reveal_in_dir,
        ]),
    )
}
