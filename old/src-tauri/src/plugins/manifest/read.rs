//! Reading `textus-plugin.json` whole: what the window shows and runs is
//! what this returns, so every rule is here once.

use super::json::{list, object, object_or_empty, optional_text, text, text_or_empty, Read};
use super::types::*;
use super::{grants, is_permission, is_version, LISTS, RULES};
use serde_json::Value;
use std::collections::BTreeMap;

/// `manifest` as written, read and checked; the error says what is wrong,
/// in English, for the plugin's author.
pub fn read(manifest: &str) -> Read<PluginManifest> {
    let json: Value = serde_json::from_str(manifest)
        .map_err(|e| format!("textus-plugin.json is not JSON: {e}"))?;
    read_value(&json)
}

pub fn read_value(json: &Value) -> Read<PluginManifest> {
    let m = object(json, "textus-plugin.json")?;
    let id = text(m.get("id"), "id")?;
    super::super::require_id(&id)
        .map_err(|_| format!("id \"{id}\" must be publisher.name, lowercase."))?;
    let version = text(m.get("version"), "version")?;
    if !is_version(&version) {
        return Err(format!("version \"{version}\" must be like 1.0.0."));
    }
    let engines = object_or_empty(m.get("engines"), "engines")?;
    let permissions = list(m.get("permissions"), "permissions")?
        .iter()
        .map(|p| match p.as_str() {
            Some(p) if is_permission(p) => Ok(p.to_string()),
            _ => Err(format!("No permission {}.", shown(p))),
        })
        .collect::<Read<Vec<_>>>()?;
    let background = optional_text(m.get("background"), "background")?;
    let requires = list(m.get("requires"), "requires")?
        .iter()
        .enumerate()
        .map(|(i, r)| {
            let need = object(r, &format!("requires[{i}]"))?;
            let setting = text(need.get("setting"), &format!("requires[{i}].setting"))?;
            let Some(setting) = RequiredSetting::named(&setting) else {
                return Err(format!(
                    "requires[{i}].setting \"{setting}\" is not one of {}.",
                    RequiredSetting::ALL.join(", ")
                ));
            };
            Ok(Requirement {
                setting,
                reason: optional_text(need.get("reason"), &format!("requires[{i}].reason"))?,
            })
        })
        .collect::<Read<Vec<_>>>()?;
    // What makes a plugin the desktop's only (manifest-rules.json). Keeping
    // Textus running in the background makes desktop the default, but a
    // plugin that only asks for that works without it where there is no
    // tray, and naming ios says so.
    let desktop_only: Vec<_> = RULES
        .desktop_only
        .iter()
        .filter(|rule| {
            rule.field.as_ref().is_some_and(|f| m.contains_key(f))
                || rule
                    .permission
                    .as_ref()
                    .is_some_and(|p| permissions.contains(p))
        })
        .collect();
    let desktop_by_default = !desktop_only.is_empty()
        || requires
            .iter()
            .any(|r| r.setting == RequiredSetting::RunInBackground);
    let platforms = match m.get("platforms") {
        None if desktop_by_default => vec![PluginPlatform::Desktop],
        None => LISTS
            .platforms
            .iter()
            .filter_map(|p| PluginPlatform::named(p))
            .collect(),
        Some(given) => list(Some(given), "platforms")?
            .iter()
            .map(|p| {
                p.as_str()
                    .and_then(PluginPlatform::named)
                    .ok_or_else(|| format!("No platform {}: desktop or ios.", shown(p)))
            })
            .collect::<Read<Vec<_>>>()?,
    };
    if let Some(rule) = desktop_only.first() {
        if platforms.contains(&PluginPlatform::Ios) {
            return Err(rule.error.clone());
        }
    }
    let mut l10n = BTreeMap::new();
    if let Some(tables) = m.get("l10n") {
        for (lang, table) in object(tables, "l10n")? {
            let strings = object(table, &format!("l10n.{lang}"))?;
            l10n.insert(
                lang.clone(),
                strings
                    .iter()
                    .filter_map(|(k, v)| Some((k.clone(), v.as_str()?.to_string())))
                    .collect(),
            );
        }
    }
    let needs_textus_ai = match m.get("needsTextusAi") {
        None => false,
        Some(Value::Bool(b)) => *b,
        Some(_) => return Err("needsTextusAi is true or false.".into()),
    };
    let contributes = super::contributes::contributes(m.get("contributes"), &id)?;
    let listed = serde_json::to_value(&contributes).unwrap_or_default();
    for need in &RULES.contribution_needs {
        let has = listed[&need.contributes]
            .as_array()
            .is_some_and(|l| !l.is_empty());
        if has && !grants(&permissions, &need.permission) {
            return Err(format!(
                "contributes.{} needs {}.",
                need.contributes, need.permission
            ));
        }
    }
    let category = text_or_empty(m.get("category"), "category")?;
    Ok(PluginManifest {
        name: text(m.get("name"), "name")?,
        publisher: text(m.get("publisher"), "publisher")?,
        author: optional_text(m.get("author"), "author")?,
        description: text_or_empty(m.get("description"), "description")?,
        icon: optional_text(m.get("icon"), "icon")?,
        license: optional_text(m.get("license"), "license")?,
        repository: optional_text(m.get("repository"), "repository")?,
        engine: text(engines.get("textus"), "engines.textus")?,
        platforms,
        main: main(m.get("main"))?,
        background,
        activation_events: list(m.get("activationEvents"), "activationEvents")?
            .iter()
            .enumerate()
            .map(|(i, e)| text(Some(e), &format!("activationEvents[{i}]")))
            .collect::<Read<Vec<_>>>()?,
        requires,
        needs_textus_ai,
        // One this Textus doesn't know reads as none: an older Textus still
        // lists the plugin, under Other.
        category: RULES.categories.contains(&category).then_some(category),
        contributes,
        l10n,
        id,
        version,
        permissions,
    })
}

/// `main`: one file, or several run in order; the host takes no imports.
fn main(value: Option<&Value>) -> Read<Option<Vec<String>>> {
    let Some(value) = value else { return Ok(None) };
    let files = match value {
        Value::String(_) => std::slice::from_ref(value),
        other => list(Some(other), "main")?,
    };
    files
        .iter()
        .enumerate()
        .map(|(i, f)| text(Some(f), &format!("main[{i}]")))
        .collect::<Read<Vec<_>>>()
        .map(Some)
}

/// A value as the error names it, in quotes: a string as written, else its
/// JSON.
fn shown(value: &Value) -> String {
    let inner = value
        .as_str()
        .map_or_else(|| value.to_string(), str::to_string);
    format!("\"{inner}\"")
}
