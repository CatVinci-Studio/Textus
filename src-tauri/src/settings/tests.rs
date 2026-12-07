use super::*;

fn obj(value: Value) -> Map<String, Value> {
    value.as_object().cloned().unwrap_or_default()
}

#[test]
fn only_a_pinned_appearance_overrides_the_system() {
    assert_eq!(
        app_theme(&json!({ "theme": "dark" })),
        Some(tauri::Theme::Dark)
    );
    assert_eq!(
        app_theme(&json!({ "theme": "light" })),
        Some(tauri::Theme::Light)
    );
    assert_eq!(app_theme(&json!({ "theme": "system" })), None);
    assert_eq!(app_theme(&json!({})), None);
    assert_eq!(app_theme(&json!({ "theme": 42 })), None);
}

#[test]
fn the_appearance_gives_windows_the_page_background() {
    // Checked against the page itself: a window must open in exactly the colour
    // index.html paints first and ui/base.css's --doc-bg (--ui-bg follows it) keeps.
    let index = include_str!("../../../index.html");
    let app_css = include_str!("../../../src/ui/tokens/base.css");
    let none = json!({});
    for (theme, app_css_rule) in [
        ("dark", ":root[data-theme=\"dark\"] {"),
        ("light", ":root {"),
    ] {
        let Some(tauri::window::Color(r, g, b, a)) =
            window_background(&json!({ "theme": theme }), &none, &none, None)
        else {
            panic!("no window background for a pinned {theme}");
        };
        let hex = format!("#{r:02x}{g:02x}{b:02x}");
        assert_eq!(a, 0xff, "{theme}: an opaque window");
        let index_rule = format!("html[data-theme=\"{theme}\"] {{");
        assert_eq!(
            declared(index, &index_rule, "background:").expect("index.html's rule"),
            format!("var(--boot-bg, {hex})"),
            "index.html, {theme}"
        );
        assert_eq!(
            declared(app_css, app_css_rule, "--doc-bg:").expect("base.css's rule"),
            hex,
            "ui/base.css, {theme}"
        );
        // "system": the same under the system's own appearance.
        let system = match theme {
            "dark" => {
                &index[index
                    .find("(prefers-color-scheme: dark)")
                    .expect("a dark rule")..]
            }
            _ => index,
        };
        assert_eq!(
            declared(system, "html {", "background:").expect("index.html's system rule"),
            format!("var(--boot-bg, {hex})"),
            "index.html, system {theme}"
        );
    }
    // "system" or missing with the system's mode unknown, or unreadable:
    // the toolkit's own default.
    assert_eq!(
        window_background(&json!({ "theme": "system" }), &none, &none, None),
        None
    );
    assert_eq!(window_background(&json!({}), &none, &none, None), None);
    assert_eq!(
        window_background(&json!({ "theme": 1 }), &none, &none, Some(true)),
        None
    );
    // "system" with the system's mode known (Windows): the page's colour for it.
    let dark = window_background(&json!({ "theme": "system" }), &none, &none, Some(true));
    assert_eq!(
        dark,
        window_background(&json!({ "theme": "dark" }), &none, &none, None)
    );
    let light = window_background(&json!({}), &none, &none, Some(false));
    assert_eq!(
        light,
        window_background(&json!({ "theme": "light" }), &none, &none, None)
    );
}

#[test]
fn a_theme_gives_windows_its_own_page_background() {
    use tauri::window::Color;
    let none = json!({});
    let paper = |theme: &str| {
        window_background(
            &json!({ "theme": theme, "themeId": "paper" }),
            &none,
            &none,
            None,
        )
    };
    // content-themes.css's --doc-bg for Paper, light and dark.
    assert_eq!(paper("light"), Some(Color(0xfa, 0xf6, 0xee, 0xff)));
    assert_eq!(paper("dark"), Some(Color(0x1f, 0x1b, 0x16, 0xff)));
    // Prism keeps the default page.
    assert_eq!(
        window_background(
            &json!({ "theme": "dark", "themeId": "prism" }),
            &none,
            &none,
            None
        ),
        window_background(&json!({ "theme": "dark" }), &none, &none, None)
    );
    // An imported theme: the chrome the frontend last derived for it from
    // this stylesheet in this appearance, as applyThemeChrome writes it.
    let settings = json!({ "theme": "dark", "themeId": "mine" });
    // Measured as JavaScript does: 20 UTF-16 units, 23 bytes.
    let sources = json!({ "light": "p {}", "dark": "p { content: \"é—\"; }" });
    let chrome = |id: &str, dark: bool, source_length: usize| {
        json!({ "themeChrome": {
            "id": id, "dark": dark, "sourceLength": source_length,
            "css": ":root { --ui-bg: rgb(18, 52, 86) !important;\n--ui-text: rgb(1, 2, 3) !important; }",
        } })
    };
    assert_eq!(
        window_background(&settings, &chrome("mine", true, 20), &sources, None),
        Some(Color(18, 52, 86, 0xff))
    );
    // Derived for another theme, the other appearance, a stylesheet since
    // changed, or with the stylesheet left out of the boot script: the default.
    let default = window_background(&json!({ "theme": "dark" }), &none, &none, None);
    for (ui_state, theme_css) in [
        (chrome("other", true, 20), &sources),
        (chrome("mine", false, 20), &sources),
        (chrome("mine", true, 23), &sources),
        (chrome("mine", true, 20), &Value::Null),
    ] {
        assert_eq!(
            window_background(&settings, &ui_state, theme_css, None),
            default
        );
    }
}

#[test]
fn the_proxy_follows_the_settings() {
    // SOCKS5 resolves names at the proxy (socks5h): on an intranet this
    // computer's own DNS can't look up an address elsewhere, and socks5://
    // would ask it to.
    proxy_changed(
        &json!({ "proxyType": "socks5", "proxyHost": " 127.0.0.1 ", "proxyPort": "7890" }),
    );
    assert_eq!(
        aicompat::http::proxy_url().as_deref(),
        Some("socks5h://127.0.0.1:7890")
    );
    // A whole URL pasted into the address is taken as is: prefixing another
    // scheme onto it made a host literally named "http", which then failed
    // to resolve.
    proxy_changed(&json!({
        "proxyType": "http",
        "proxyHost": "http://192.168.1.1:7890",
        "proxyPort": "7890",
    }));
    assert_eq!(
        aicompat::http::proxy_url().as_deref(),
        Some("http://192.168.1.1:7890")
    );
    proxy_changed(&json!({
        "proxyType": "socks5",
        "proxyHost": "socks5://192.168.1.1:1080",
    }));
    assert_eq!(
        aicompat::http::proxy_url().as_deref(),
        Some("socks5h://192.168.1.1:1080")
    );
    proxy_changed(&json!({ "proxyType": "http", "proxyHost": "proxy.lan" }));
    assert_eq!(
        aicompat::http::proxy_url().as_deref(),
        Some("http://proxy.lan")
    );
    // A proxy that asks for a name and password (the frontend's
    // proxyUsername/proxyPassword): they go into the URL's userinfo,
    // encoded, which reqwest answers with Basic auth.
    proxy_changed(&json!({
        "proxyType": "http",
        "proxyHost": "proxy.lan",
        "proxyPort": "8080",
        "proxyUsername": " alice ",
        "proxyPassword": "p@ss:w%41rd ",
    }));
    assert_eq!(
        aicompat::http::proxy_url().as_deref(),
        Some("http://alice:p%40ss%3Aw%2541rd%20@proxy.lan:8080/")
    );
    // Direct; and none (the old default), system or no host: the system's.
    proxy_changed(&json!({ "proxyType": "direct", "proxyHost": "proxy.lan" }));
    assert_eq!(aicompat::http::proxy_url(), None);
    for kind in ["none", "system"] {
        proxy_changed(&json!({ "proxyType": kind, "proxyHost": "proxy.lan" }));
        assert_eq!(
            aicompat::http::current_route(),
            aicompat::http::Route::System
        );
    }
    proxy_changed(&json!({ "proxyType": "http", "proxyHost": "" }));
    assert_eq!(
        aicompat::http::current_route(),
        aicompat::http::Route::System
    );
    proxy_changed(&json!({ "proxyType": "direct" }));
}

#[test]
fn a_name_or_password_change_reapplies_the_proxy() {
    // Each field is patched on its own as the user types; a proxy that asks
    // for a name and password must be rebuilt when only those change, or
    // requests keep going out without them.
    assert!(proxy_keys_changed(&obj(
        json!({ "proxyUsername": "alice" })
    )));
    assert!(proxy_keys_changed(&obj(
        json!({ "proxyPassword": "secret" })
    )));
    assert!(proxy_keys_changed(&obj(json!({ "proxyType": "http" }))));
    assert!(!proxy_keys_changed(&obj(json!({ "theme": "dark" }))));
}

#[cfg(desktop)]
#[test]
fn background_mode_is_off_until_asked_for() {
    assert!(!flag_default(crate::background::ENABLED_SETTING));
}
