use super::{builder, Group};
use tauri_specta::collect_commands;

pub(super) fn group() -> Group {
    (
        // The windows: what one opens with, tabs between them, the menu bar,
        // floating and web views, the session.
        "window.ts",
        builder()
            .commands(collect_commands![
                crate::launch::take_pending_window,
                crate::launch::take_pending_show_help,
                crate::launch::take_pending_menu_event,
                crate::launch::take_pending_open_folder,
                crate::launch::open_paths,
                crate::launch::open_folder_in_new_window,
                crate::tab_drag::take_detached_tab,
                crate::tab_drag::move_tab_to_new_window,
                crate::tab_drag::start_floating_tab_drag,
                crate::drag_modifiers::drag_modifiers,
                crate::commands::floating_window::floating_desktop_supported,
                crate::commands::floating_window::open_floating_window,
                crate::commands::floating_window::close_floating_window,
                crate::commands::floating_window::resize_floating_window,
                crate::commands::floating_window::floating_window_position,
                crate::commands::floating_window::show_floating_owner,
                crate::commands::chat_window::take_chat_handoff,
                crate::commands::chat_window::detach_chat_window,
                crate::commands::web_page::web_page_show,
                crate::commands::web_page::web_page_hide,
                crate::commands::web_page::web_page_close,
                crate::commands::web_page::web_page_navigate,
                crate::commands::web_page::web_page_reload,
                crate::commands::chat_window::current_chat_window,
                crate::commands::traffic_lights::set_window_bar_height,
                crate::commands::traffic_lights::set_window_title,
                crate::menu::trigger_menu_item,
                crate::menu::list_recent_files,
                crate::menu::list_recent_folders,
                crate::menu::set_menu_labels,
                crate::menu::set_menu_checks,
                crate::menu::set_menu_key_scope,
                crate::menu::set_menu_accelerators,
                crate::menu::set_menu_themes,
                crate::commands::session::update_window_session,
                crate::commands::session::window_session_current,
                crate::commands::session::cancel_session_quit,
            ])
            .constant(
                "CHAT_WINDOWS_CHANGED",
                crate::commands::chat_window::CHAT_WINDOWS_CHANGED,
            ),
    )
}
