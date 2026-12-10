use super::{builder, Group};
use tauri_specta::collect_commands;

pub(super) fn group() -> Group {
    (
        "app.ts",
        builder()
            .commands(collect_commands![
                crate::commands::native_edit::edit_natively,
                crate::commands::clipboard::clipboard_text,
                crate::commands::input_source::set_roman_input,
                crate::commands::system_info::system_info,
                crate::commands::system_info::send_problem_report,
                crate::commands::links::open_community_page,
                crate::commands::links::open_about_link,
                crate::commands::links::open_web_link,
                crate::commands::links::open_tutorials_page,
                crate::commands::web_asset::web_asset,
                crate::commands::linked_file::open_linked_file,
                crate::commands::cli::cli_command_status,
                crate::commands::cli::install_cli_command,
                crate::cli::app::cli_listening,
                crate::cli::app::cli_respond,
                crate::background::background_status,
                crate::distribution::app_distribution,
                crate::memory_level::memory_state,
                crate::commands::update::check_for_update::<tauri::Wry>,
                crate::commands::update::quit_and_relaunch,
                crate::commands::update::install_after_quit::<tauri::Wry>,
            ])
            .constant("BACKGROUND_STATUS", crate::background::STATUS_EVENT)
            .constant("TUTORIAL_CLIPS", crate::commands::links::TUTORIAL_CLIPS),
    )
}
