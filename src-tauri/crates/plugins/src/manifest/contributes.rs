//! Reading what a plugin adds to the interface (`contributes`), each part
//! checked and named in the error when it is wrong, for the plugin's author.

use super::json::{
    each, js_regex, list, number, object, object_or_empty, optional_text, text, texts, Json, Read,
};
use super::parts;
use super::types::*;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};

/// The fences Textus draws itself (its diagrams, and math): a plugin can't
/// take them. The diagrams are data the window reads too.
static BUILT_IN_BLOCKS: std::sync::LazyLock<Vec<String>> = std::sync::LazyLock::new(|| {
    let diagrams: Vec<String> = serde_json::from_str(include_str!(
        "../../../../../src/editor/diagram-languages.json"
    ))
    .expect("src/editor/diagram-languages.json is the diagram languages");
    diagrams
        .into_iter()
        .chain(["math", "latex", "katex", "tex"].map(String::from))
        .collect()
});

/// A contributed id must start with the plugin's id, so two plugins can't
/// take each other's commands or views.
fn own_id(value: Option<&Value>, plugin: &str, what: &str) -> Read<String> {
    let id = text(value, what)?;
    let local = id.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
    if !id.starts_with(&format!("{plugin}.")) || !local {
        return Err(format!("{what} \"{id}\" must start with \"{plugin}.\"."));
    }
    Ok(id)
}

fn view_type(value: Option<&Value>, what: &str) -> Read<ViewType> {
    match value {
        None => Ok(ViewType::Webview),
        Some(v) => v
            .as_str()
            .and_then(ViewType::named)
            .ok_or_else(|| format!("{what} must be \"list\" or \"webview\".")),
    }
}

/// A floating view's side: 160 points unless given, never under 64 or over
/// 480 - it floats over other things, so it stays small.
fn floating_side(value: Option<&Value>, what: &str) -> Read<u32> {
    let side = number(value, what)?.unwrap_or(160.0);
    if !(64.0..=480.0).contains(&side) {
        return Err(format!("{what} must be from 64 to 480."));
    }
    Ok(side.round() as u32)
}

/// The entries among a kind's names: a later Textus's are left out.
fn known<T>(names: Vec<String>, named: fn(&str) -> Option<T>) -> Vec<T> {
    names.iter().filter_map(|n| named(n)).collect()
}

/// A command's `runs`: one of Textus's own commands ("textus.…") and its
/// arguments.
fn textus_run(raw: &Value, at: &str) -> Read<TextusRun> {
    let o = object(raw, at)?;
    let command = text(o.get("command"), &format!("{at}.command"))?;
    if !command.starts_with("textus.") {
        return Err(format!(
            "{at}.command must be one of Textus's (\"textus.…\")."
        ));
    }
    Ok(TextusRun {
        command,
        args: list(o.get("args"), &format!("{at}.args"))?.to_vec(),
    })
}

/// Commands, and the places that name them.
struct Declared(HashSet<String>);

impl Declared {
    fn command(&self, value: Option<&Value>, what: &str) -> Read<String> {
        let command = text(value, what)?;
        if !self.0.contains(&command) {
            return Err(format!(
                "{what} \"{command}\" is not in contributes.commands."
            ));
        }
        Ok(command)
    }
}

pub fn contributes(raw: Option<&Value>, id: &str) -> Read<Contributes> {
    let c = object_or_empty(raw, "contributes")?;
    let commands = each(c, "commands", |o, at| {
        Ok(CommandContribution {
            command: own_id(o.get("command"), id, &format!("{at}.command"))?,
            title: text(o.get("title"), &format!("{at}.title"))?,
            runs: o
                .get("runs")
                .map(|r| textus_run(r, &format!("{at}.runs")))
                .transpose()?,
        })
    })?;
    let declared = Declared(commands.iter().map(|c| c.command.clone()).collect());
    let keybindings = each(c, "keybindings", |o, at| {
        Ok(KeybindingContribution {
            command: declared.command(o.get("command"), &format!("{at}.command"))?,
            key: text(o.get("key"), &format!("{at}.key"))?.to_lowercase(),
        })
    })?;
    let mut menus = BTreeMap::new();
    for (place, items) in object_or_empty(c.get("menus"), "contributes.menus")? {
        let Some(menu) = MenuId::named(place) else {
            return Err(format!("contributes.menus: no menu \"{place}\"."));
        };
        let base = format!("contributes.menus.{place}");
        let read = list(Some(items), &base)?
            .iter()
            .enumerate()
            .map(|(i, x)| {
                let at = format!("{base}[{i}]");
                let o = object(x, &at)?;
                Ok(MenuContribution {
                    command: declared.command(o.get("command"), &format!("{at}.command"))?,
                    when: optional_text(o.get("when"), &format!("{at}.when"))?,
                    icon: optional_text(o.get("icon"), &format!("{at}.icon"))?,
                })
            })
            .collect::<Read<Vec<_>>>()?;
        menus.insert(menu, read);
    }
    let sidebar_tabs = each(c, "sidebarTabs", |o, at| {
        Ok(SidebarTabContribution {
            id: own_id(o.get("id"), id, &format!("{at}.id"))?,
            title: text(o.get("title"), &format!("{at}.title"))?,
            r#type: view_type(o.get("type"), &format!("{at}.type"))?,
            icon: optional_text(o.get("icon"), &format!("{at}.icon"))?,
        })
    })?;
    let views = each(c, "views", |o, at| {
        Ok(ViewContribution {
            id: own_id(o.get("id"), id, &format!("{at}.id"))?,
            title: text(o.get("title"), &format!("{at}.title"))?,
            r#type: view_type(o.get("type"), &format!("{at}.type"))?,
            zoom: page_zoom(o),
        })
    })?;
    let custom_editors = each(c, "customEditors", |o, at| custom_editor(o, at, id))?;
    let settings = list(c.get("settings"), "contributes.settings")?
        .iter()
        .enumerate()
        .map(|(i, x)| parts::setting(x, &format!("contributes.settings[{i}]")))
        .collect::<Read<Vec<_>>>()?;
    let keys: HashSet<&str> = settings.iter().map(|s| s.key.as_str()).collect();
    for (i, s) in settings.iter().enumerate() {
        // The key a `when` reads: its first word.
        let on = s.when.as_deref().and_then(|w| {
            let start = w.find(|c: char| c.is_ascii_alphanumeric() || "_.-".contains(c))?;
            let rest = &w[start..];
            let end = rest
                .find(|c: char| !(c.is_ascii_alphanumeric() || "_.-".contains(c)))
                .unwrap_or(rest.len());
            Some(&rest[..end])
        });
        if let Some(on) = on.filter(|on| !keys.contains(on)) {
            return Err(format!(
                "contributes.settings[{i}].when names \"{on}\", which is no setting."
            ));
        }
    }
    let settings_page = c
        .get("settingsPage")
        .map(|p| {
            let page = object(p, "contributes.settingsPage")?;
            Ok::<_, String>(SettingsPage {
                title: text(page.get("title"), "contributes.settingsPage.title")?,
            })
        })
        .transpose()?;
    let ai_tools = each(c, "aiTools", |o, at| {
        let name = text(o.get("name"), &format!("{at}.name"))?;
        let shaped = (1..=40).contains(&name.len())
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
        if !shaped {
            return Err(format!(
                "{at}.name \"{name}\" must be letters, digits, _ or -."
            ));
        }
        let parameters = match o.get("parameters") {
            None => serde_json::json!({ "type": "object", "properties": {} })
                .as_object()
                .cloned()
                .unwrap_or_default(),
            Some(p) => object(p, &format!("{at}.parameters"))?.clone(),
        };
        Ok(AiToolContribution {
            name,
            description: text(o.get("description"), &format!("{at}.description"))?,
            parameters,
        })
    })?;
    let completions = each(c, "completions", |o, at| {
        let place = match o.get("where") {
            None => CompletionPlace::Any,
            Some(w) => {
                let w = text(Some(w), &format!("{at}.where"))?;
                CompletionPlace::named(&w).ok_or_else(|| {
                    format!("{at}.where must be \"math\", \"text\", \"any\" or \"code\".")
                })?
            }
        };
        let pattern = text(o.get("pattern"), &format!("{at}.pattern"))?;
        // As it is compiled: unicode, at the caret's end.
        if !js_regex(&format!("(?:{pattern})$")) {
            return Err(format!("{at}.pattern is not a regular expression."));
        }
        Ok(CompletionContribution {
            id: own_id(o.get("id"), id, &format!("{at}.id"))?,
            r#where: place,
            pattern,
            title: o
                .get("title")
                .map(|t| text(Some(t), &format!("{at}.title")))
                .transpose()?,
        })
    })?;
    let links = each(c, "links", |o, at| {
        let pattern = text(o.get("pattern"), &format!("{at}.pattern"))?;
        if !js_regex(&pattern) {
            return Err(format!("{at}.pattern is not a regular expression."));
        }
        Ok(LinkContribution {
            pattern,
            command: declared.command(o.get("command"), &format!("{at}.command"))?,
        })
    })?;
    let status_items = each(c, "statusItems", |o, at| {
        let tooltip = optional_text(o.get("tooltip"), &format!("{at}.tooltip"))?;
        Ok(StatusItemContribution {
            id: text(o.get("id"), &format!("{at}.id"))?,
            text: text(o.get("text"), &format!("{at}.text"))?,
            tooltip,
            command: o
                .get("command")
                .map(|v| declared.command(Some(v), &format!("{at}.command")))
                .transpose()?,
        })
    })?;
    let code_blocks = each(c, "codeBlocks", code_block)?;
    let floating_views = each(c, "floatingViews", |o, at| {
        let place = match o.get("place") {
            None => FloatingPlace::Either,
            Some(p) => p.as_str().and_then(FloatingPlace::named).ok_or_else(|| {
                format!("{at}.place must be \"desktop\", \"window\" or \"either\".")
            })?,
        };
        Ok(FloatingViewContribution {
            id: own_id(o.get("id"), id, &format!("{at}.id"))?,
            title: text(o.get("title"), &format!("{at}.title"))?,
            width: floating_side(o.get("width"), &format!("{at}.width"))?,
            height: floating_side(o.get("height"), &format!("{at}.height"))?,
            place,
        })
    })?;
    // A kind this Textus doesn't know is a later one's: left out.
    let suggest_for = known(
        texts(c.get("suggestFor"), "contributes.suggestFor")?,
        SuggestKind::named,
    );
    let embeds = each(c, "embeds", |o, at| {
        Ok(EmbedContribution {
            id: own_id(o.get("id"), id, &format!("{at}.id"))?,
            targets: known(
                texts(o.get("targets"), &format!("{at}.targets"))?,
                EmbedKind::named,
            ),
        })
    })?;
    let agents = each(c, "agents", |o, at| agent(o, at, id))?;
    let hovers = known(
        texts(c.get("hovers"), "contributes.hovers")?,
        HoverKind::named,
    );
    let block_menu = match c.get("blockMenu") {
        None => false,
        Some(Value::Bool(b)) => *b,
        Some(_) => return Err("contributes.blockMenu is true or false.".into()),
    };
    let command_ids: Vec<String> = commands.iter().map(|c| c.command.clone()).collect();
    Ok(Contributes {
        block_menu,
        snippets: parts::snippets(c)?,
        walkthroughs: parts::walkthroughs(c, &command_ids)?,
        ai_tools,
        completions,
        embeds,
        hovers,
        links,
        status_items,
        code_blocks,
        floating_views,
        agents,
        commands,
        keybindings,
        menus,
        sidebar_tabs,
        views,
        custom_editors,
        document_types: parts::document_types(c)?,
        folder_documents: parts::folder_documents(c)?,
        text_files: parts::text_files(c)?,
        code_languages: parts::code_languages(c, &BUILT_IN_BLOCKS)?,
        file_icon_themes: parts::file_icon_themes(c)?,
        settings,
        settings_page,
        suggest_for,
    })
}

fn custom_editor(o: &Json, at: &str, id: &str) -> Read<CustomEditorContribution> {
    let patterns = if o.get("filenamePatterns").is_none() && o.get("frontMatter").is_some() {
        Vec::new()
    } else {
        texts(o.get("filenamePatterns"), &format!("{at}.filenamePatterns"))?
            .into_iter()
            .map(|p| p.to_lowercase())
            .collect()
    };
    let front_matter = texts(o.get("frontMatter"), &format!("{at}.frontMatter"))?;
    if patterns.is_empty() && front_matter.is_empty() {
        return Err(format!("{at}.filenamePatterns is empty."));
    }
    Ok(CustomEditorContribution {
        view_type: own_id(o.get("viewType"), id, &format!("{at}.viewType"))?,
        display_name: text(o.get("displayName"), &format!("{at}.displayName"))?,
        filename_patterns: patterns,
        front_matter,
        priority: if o.get("priority").and_then(Value::as_str) == Some("option") {
            EditorPriority::Offered
        } else {
            EditorPriority::Default
        },
        zoom: page_zoom(o),
    })
}

/// How a page takes the zoom; a way this Textus doesn't know is a later
/// one's, left out (the page then zooms as by default).
fn page_zoom(o: &Json) -> Option<PageZoom> {
    o.get("zoom")
        .and_then(Value::as_str)
        .and_then(PageZoom::named)
}

fn code_block(o: &Json, at: &str) -> Read<CodeBlockContribution> {
    let language = text(o.get("language"), &format!("{at}.language"))?.to_lowercase();
    let mut chars = language.chars();
    let word = chars.next().is_some_and(|c| c.is_ascii_lowercase())
        && language.len() <= 32
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if !word {
        return Err(format!(
            "{at}.language \"{language}\" must be a lowercase word."
        ));
    }
    if BUILT_IN_BLOCKS.contains(&language) {
        return Err(format!(
            "{at}.language \"{language}\" is drawn by Textus itself."
        ));
    }
    fn only<T>(
        o: &Json,
        at: &str,
        key: &str,
        named: fn(&str) -> Option<T>,
        only: &str,
    ) -> Read<Option<T>> {
        o.get(key)
            .map(|v| {
                v.as_str()
                    .and_then(named)
                    .ok_or_else(|| format!("{at}.{key} can only be \"{only}\"."))
            })
            .transpose()
    }
    Ok(CodeBlockContribution {
        frame: only(o, at, "frame", BlockFrame::named, "none")?,
        size: only(o, at, "size", BlockSize::named, "interface")?,
        zoom: page_zoom(o),
        width: only(o, at, "width", BlockWidth::named, "full")?,
        title: optional_text(o.get("title"), &format!("{at}.title"))?,
        language,
    })
}

fn agent(o: &Json, at: &str, id: &str) -> Read<AgentContribution> {
    let env = object_or_empty(o.get("env"), &format!("{at}.env"))?;
    Ok(AgentContribution {
        id: own_id(o.get("id"), id, &format!("{at}.id"))?,
        name: text(o.get("name"), &format!("{at}.name"))?,
        command: text(o.get("command"), &format!("{at}.command"))?,
        args: list(o.get("args"), &format!("{at}.args"))?
            .iter()
            .enumerate()
            .map(|(j, a)| text(Some(a), &format!("{at}.args[{j}]")))
            .collect::<Read<Vec<_>>>()?,
        env: env
            .iter()
            .map(|(k, v)| Ok((k.clone(), text(Some(v), &format!("{at}.env.{k}"))?)))
            .collect::<Read<BTreeMap<_, _>>>()?,
        setup: optional_text(o.get("setup"), &format!("{at}.setup"))?,
        provider: optional_text(o.get("provider"), &format!("{at}.provider"))?,
        ask_mode: optional_text(o.get("askMode"), &format!("{at}.askMode"))?,
        // "" says the agent signs in by itself: no sign-in step offered.
        sign_in: match o.get("signIn") {
            None => None,
            Some(Value::String(s)) if s.is_empty() => Some(String::new()),
            Some(v) => Some(text(Some(v), &format!("{at}.signIn"))?),
        },
    })
}
