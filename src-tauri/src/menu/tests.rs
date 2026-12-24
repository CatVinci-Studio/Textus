#[test]
fn a_recent_folder_ends_in_a_separator_to_set_it_apart_from_files() {
    assert_eq!(super::folder_menu_text("/srv/notes"), "/srv/notes/");
    assert_eq!(super::folder_menu_text("/srv/notes/"), "/srv/notes/");
    assert_eq!(super::folder_menu_text(r"D:\Notes"), r"D:\Notes\");
    assert_eq!(super::folder_menu_text("/srv/Q&A"), "/srv/Q&&A/");
}

#[test]
fn only_the_home_folder_itself_is_shortened() {
    let home = |path| super::recent::home_relative(path, "/Users/bob");
    assert_eq!(home("/Users/bob/notes.md").as_deref(), Some("~/notes.md"));
    assert_eq!(home("/Users/bob").as_deref(), Some("~"));
    assert_eq!(home("/Users/bobby/notes.md"), None);
}

#[test]
fn the_menu_table_reads_whole() {
    use super::table::{Node, TABLE};
    fn walk(nodes: &[Node], seen: &mut Vec<String>) {
        for node in nodes {
            match node {
                Node::Menu(menu) => {
                    seen.push(format!("menu:{}", menu.menu));
                    walk(&menu.items, seen);
                }
                Node::Item(item) => {
                    assert!(
                        item.id.is_some() || item.predefined.is_some(),
                        "{} has neither id nor predefined",
                        item.en
                    );
                    seen.push(item.label_key());
                }
                Node::Line(line) => assert_eq!(line, "-"),
                _ => {}
            }
        }
    }
    let mut seen = Vec::new();
    for menu in &TABLE.bar {
        seen.push(format!("menu:{}", menu.menu));
        walk(&menu.items, &mut seen);
    }
    for key in [
        "menu:open-recent",
        "menu:plugins",
        "menu:theme",
        "toggle-appearance",
        "settings",
        "quit",
        "predefined:undo",
    ] {
        assert!(seen.iter().any(|s| s == key), "no {key}");
    }
    assert_eq!(super::table::text_en("recent-none"), "No Recent Files");
}

#[test]
fn keys_reach_muda_as_it_reads_them() {
    assert_eq!(
        super::table::accelerator("mod+shift+s"),
        "CmdOrCtrl+Shift+s"
    );
    assert_eq!(super::table::accelerator("ctrl+`"), "Ctrl+`");
    assert_eq!(super::table::accelerator("mod+="), "CmdOrCtrl+=");
}

/// Only a Mac's bar carries keys; elsewhere the page answers every one, so
/// none can run twice.
#[test]
fn only_a_mac_bar_has_accelerators() {
    let save = super::table::find_item("save-file").expect("save-file");
    assert_eq!(save.accelerator().is_some(), cfg!(target_os = "macos"));
}

/// Behind a dialog nothing but Quit and a Mac's own Edit items answers; in a
/// text field outside the document, nothing that writes into the document.
#[test]
fn the_key_scope_turns_off_what_would_act_behind() {
    use super::scope::{answers, MenuKeyScope as S, Needs as N};
    for needs in [N::Text, N::Window, N::Nothing] {
        assert!(answers(needs, S::Document));
    }
    assert!(!answers(N::Text, S::Field));
    assert!(answers(N::Window, S::Field));
    assert!(!answers(N::Window, S::Modal));
    assert!(answers(N::Nothing, S::Modal));
    let quit = super::table::find_item("quit").expect("quit");
    assert!(quit.always);
    let bold = super::table::find_item("toggle-mark:bold").expect("bold");
    assert!(bold.editor);
}

/// The bar shows the focused window's scope; a window that never said
/// where its keys are (a plugin's) counts as a field, so Format's keys
/// can't reach a document from it.
#[test]
fn each_window_has_its_own_key_scope() {
    use super::scope::{KeyScopeState, MenuKeyScope as S};
    let mut state = KeyScopeState::default();
    state.windows.insert("main".into(), S::Document);
    state.windows.insert("chat-1".into(), S::Field);
    assert_eq!(state.of("main"), S::Document);
    assert_eq!(state.of("chat-1"), S::Field);
    assert_eq!(state.of("plugin-view"), S::Field);
}
