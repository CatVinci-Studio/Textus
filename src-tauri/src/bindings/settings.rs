use super::{builder, Group};
use tauri_specta::collect_commands;

pub(super) fn group() -> Group {
    (
        // What is kept between runs: settings, the interface's state, AI
        // conversations, themes.
        "settings.ts",
        builder()
            .commands(collect_commands![
                crate::commands::fonts::system_font_families,
                crate::commands::themes::save_theme_css,
                crate::commands::themes::load_theme_css,
                crate::commands::themes::delete_theme,
                crate::commands::theme_gallery::theme_gallery_catalog,
                crate::commands::theme_gallery::theme_gallery_css,
                crate::commands::theme_gallery::theme_gallery_preview,
                crate::commands::default_editor::default_editor_status,
                crate::commands::default_editor::set_default_editor,
                crate::settings::settings_get,
                crate::settings::settings_patch,
                crate::settings::settings_fill_defaults,
                crate::settings::ui_state_get,
                crate::settings::ui_state_patch,
                crate::settings::history_list,
                crate::settings::history_upsert,
                crate::settings::history_remove,
                crate::settings::ai_records_export,
                crate::settings::ai_records_import,
                crate::settings::history_clear,
                crate::settings::chat_history_get,
                crate::settings::chat_history_archived,
                crate::settings::chat_history_search,
                crate::settings::chat_history_move_document,
            ])
            .constant(
                "MAX_CONVERSATIONS",
                crate::settings::chat_history::MAX_CONVERSATIONS,
            ),
    )
}
