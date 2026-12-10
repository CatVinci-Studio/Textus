//! Reading the parts of `contributes` that describe files and settings:
//! document types, text files, folder documents, code languages, icon
//! themes, snippets, walkthroughs and settings.

use super::json::{
    each, flag, list, number, object, optional_text, text, text_or_empty, texts, Json, Read,
};
use super::types::*;
use serde_json::Value;

/// Textus's own document extensions: a plugin can't take them over.
const OWN: &[&str] = &::files::extract::TEXT_DOCUMENT_EXTENSIONS;
/// The longest snippet: a page, not a document.
const LONGEST_SNIPPET: usize = 20_000;

fn is_extension(ext: &str) -> bool {
    let mut chars = ext.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && ext.len() <= 16
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-')
}

/// A fence's language name: `[a-z0-9][a-z0-9+#._-]{0,31}`.
fn is_language_name(word: &str) -> bool {
    let mut chars = word.chars();
    chars
        .next()
        .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        && word.len() <= 32
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || "+#._-".contains(c))
}

/// An extension in the list, without its dot, that isn't Textus's own.
fn extensions_of(value: Option<&Value>, at: &str) -> Read<Vec<String>> {
    let extensions = list(value, at)?
        .iter()
        .enumerate()
        .map(|(j, e)| {
            let what = format!("{at}[{j}]");
            let ext = text(Some(e), &what)?;
            let ext = ext.strip_prefix('.').unwrap_or(&ext).to_lowercase();
            if !is_extension(&ext) {
                return Err(format!("{what} isn't an extension."));
            }
            if OWN.contains(&ext.as_str()) {
                return Err(format!("{what} is Textus's own."));
            }
            Ok(ext)
        })
        .collect::<Read<Vec<_>>>()?;
    if extensions.is_empty() {
        return Err(format!("{at} is empty."));
    }
    Ok(extensions)
}

/// `documentTypes`: extensions opened as documents, with what of their
/// syntax is kept as written. Data only, no patterns: it runs on every read.
pub fn document_types(c: &Json) -> Read<Vec<DocumentTypeContribution>> {
    each(c, "documentTypes", |o, at| {
        let extensions = extensions_of(o.get("extensions"), &format!("{at}.extensions"))?;
        let keep = super::json::object_or_empty(o.get("keep"), &format!("{at}.keep"))?;
        let block_starts = texts(keep.get("blockStarts"), &format!("{at}.keep.blockStarts"))?;
        let braces = flag(keep.get("braces"), &format!("{at}.keep.braces"))?;
        let jsx = flag(keep.get("jsx"), &format!("{at}.keep.jsx"))?;
        let kept = !block_starts.is_empty() || braces || jsx;
        Ok(DocumentTypeContribution {
            extensions,
            keep: kept.then_some(VerbatimRules {
                block_starts,
                braces,
                jsx,
            }),
        })
    })
}

/// `textFiles`: extensions opened as plain text to edit in the source
/// editor, coloured as the fence language named.
pub fn text_files(c: &Json) -> Read<Vec<TextFileContribution>> {
    each(c, "textFiles", |o, at| {
        let language =
            optional_text(o.get("language"), &format!("{at}.language"))?.map(|l| l.to_lowercase());
        if language.as_deref().is_some_and(|l| !is_language_name(l)) {
            return Err(format!("{at}.language isn't a fence's language."));
        }
        Ok(TextFileContribution {
            extensions: extensions_of(o.get("extensions"), &format!("{at}.extensions"))?,
            language,
        })
    })
}

/// `folderDocuments`: folders with an extension opened as one document, the
/// first of `documents` found in them.
pub fn folder_documents(c: &Json) -> Read<Vec<FolderDocumentContribution>> {
    each(c, "folderDocuments", |o, at| {
        let extension = text(o.get("extension"), &format!("{at}.extension"))?;
        let extension = extension
            .strip_prefix('.')
            .unwrap_or(&extension)
            .to_lowercase();
        if !is_extension(&extension) {
            return Err(format!("{at}.extension isn't an extension."));
        }
        let documents = texts(o.get("documents"), &format!("{at}.documents"))?;
        for (j, name) in documents.iter().enumerate() {
            if name.contains(['/', '\\']) || name.starts_with('.') {
                return Err(format!("{at}.documents[{j}] isn't a file name."));
            }
        }
        if documents.is_empty() {
            return Err(format!("{at}.documents is empty."));
        }
        Ok(FolderDocumentContribution {
            extension,
            documents,
        })
    })
}

/// `codeLanguages`: languages coloured from a grammar file, read only once
/// a fence names one. `taken`: the fences Textus draws itself.
pub fn code_languages(c: &Json, taken: &[String]) -> Read<Vec<CodeLanguageContribution>> {
    each(c, "codeLanguages", |o, at| {
        let name = |value: Option<&Value>, what: &str| -> Read<String> {
            let word = text(value, what)?.to_lowercase();
            if !is_language_name(&word) {
                return Err(format!("{what} \"{word}\" isn't a fence's language."));
            }
            if taken.contains(&word) {
                return Err(format!("{what} \"{word}\" is drawn by Textus itself."));
            }
            Ok(word)
        };
        let path = text(o.get("path"), &format!("{at}.path"))?;
        if !path.to_lowercase().ends_with(".json") || path.split(['/', '\\']).any(|p| p == "..") {
            return Err(format!("{at}.path must be a .json file of the plugin."));
        }
        let aliases = list(o.get("aliases"), &format!("{at}.aliases"))?
            .iter()
            .enumerate()
            .map(|(j, a)| name(Some(a), &format!("{at}.aliases[{j}]")))
            .collect::<Read<Vec<_>>>()?;
        Ok(CodeLanguageContribution {
            id: name(o.get("id"), &format!("{at}.id"))?,
            aliases,
            path,
        })
    })
}

/// `fileIconThemes`: icon themes for the files and folders listed, each a
/// JSON file of the plugin's.
pub fn file_icon_themes(c: &Json) -> Read<Vec<FileIconThemeContribution>> {
    let mut seen = std::collections::HashSet::new();
    each(c, "fileIconThemes", |o, at| {
        let id = text(o.get("id"), &format!("{at}.id"))?;
        let mut chars = id.chars();
        let shaped = chars
            .next()
            .is_some_and(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
            && id.len() <= 64
            && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
        if !shaped {
            return Err(format!(
                "{at}.id must be lowercase letters, digits and dashes."
            ));
        }
        if !seen.insert(id.clone()) {
            return Err(format!("{at}.id \"{id}\" is taken."));
        }
        let path = text(o.get("path"), &format!("{at}.path"))?;
        let path = path.strip_prefix("./").unwrap_or(&path).to_string();
        if !path.to_lowercase().ends_with(".json")
            || path.starts_with('/')
            || path.split(['/', '\\']).any(|p| p == ".." || p.is_empty())
        {
            return Err(format!("{at}.path must be a .json file in the plugin."));
        }
        Ok(FileIconThemeContribution {
            id,
            label: text(o.get("label"), &format!("{at}.label"))?,
            path,
        })
    })
}

/// `snippets`: Markdown the `/` menu puts in at the caret; no code.
pub fn snippets(c: &Json) -> Read<Vec<SnippetContribution>> {
    each(c, "snippets", |o, at| {
        let body = text(o.get("body"), &format!("{at}.body"))?;
        // As the window counts a string's length: UTF-16 units.
        if body.encode_utf16().count() > LONGEST_SNIPPET {
            return Err(format!("{at}.body is longer than 20,000 characters."));
        }
        Ok(SnippetContribution {
            label: text(o.get("label"), &format!("{at}.label"))?,
            body,
            keywords: optional_text(o.get("keywords"), &format!("{at}.keywords"))?,
        })
    })
}

/// `walkthroughs`: a few steps for after it is installed; a step's command
/// is the plugin's own.
pub fn walkthroughs(c: &Json, commands: &[String]) -> Read<Vec<WalkthroughContribution>> {
    each(c, "walkthroughs", |o, at| {
        let steps = list(o.get("steps"), &format!("{at}.steps"))?
            .iter()
            .enumerate()
            .map(|(j, s)| {
                let at = format!("{at}.steps[{j}]");
                let step = object(s, &at)?;
                let command = optional_text(step.get("command"), &format!("{at}.command"))?;
                if command.as_ref().is_some_and(|c| !commands.contains(c)) {
                    return Err(format!("{at}.command isn't one of contributes.commands."));
                }
                Ok(WalkthroughStep {
                    title: text(step.get("title"), &format!("{at}.title"))?,
                    description: text_or_empty(
                        step.get("description"),
                        &format!("{at}.description"),
                    )?,
                    command,
                })
            })
            .collect::<Read<Vec<_>>>()?;
        if steps.is_empty() {
            return Err(format!("{at}.steps is empty."));
        }
        Ok(WalkthroughContribution {
            title: text(o.get("title"), &format!("{at}.title"))?,
            steps,
        })
    })
}

/// A setting's default as its type has it.
fn default_of(s: &Json, kind: SettingType, at: &str) -> Read<Option<SettingDefault>> {
    let fallback = s.get("default");
    let read = match (kind, fallback) {
        (SettingType::Button, None) => Some(None),
        (SettingType::List, Some(Value::Array(items))) => items
            .iter()
            .map(|v| v.as_str().map(str::to_string))
            .collect::<Option<Vec<_>>>()
            .map(|l| Some(SettingDefault::List(l))),
        (SettingType::Color, Some(Value::String(c))) => {
            let hex =
                c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|h| h.is_ascii_hexdigit());
            hex.then(|| Some(SettingDefault::Text(c.clone())))
        }
        (SettingType::Text | SettingType::Enum, Some(Value::String(t))) => {
            Some(Some(SettingDefault::Text(t.clone())))
        }
        (SettingType::Boolean, Some(Value::Bool(b))) => Some(Some(SettingDefault::Bool(*b))),
        (SettingType::Number, Some(Value::Number(n))) => {
            n.as_f64().map(|n| Some(SettingDefault::Number(n)))
        }
        _ => None,
    };
    read.ok_or_else(|| {
        let expected = match kind {
            SettingType::Button => "left out".to_string(),
            SettingType::List => "a list of strings".to_string(),
            SettingType::Color => "a colour like \"#3366ff\"".to_string(),
            SettingType::Enum | SettingType::Text => "a string".to_string(),
            SettingType::Boolean => "a boolean".to_string(),
            SettingType::Number => "a number".to_string(),
        };
        format!("{at}.default must be {expected}.")
    })
}

pub fn setting(raw: &Value, at: &str) -> Read<SettingContribution> {
    let s = object(raw, at)?;
    let kind = s
        .get("type")
        .and_then(Value::as_str)
        .and_then(SettingType::named)
        .ok_or_else(|| format!("{at}.type must be one of {}.", SettingType::ALL.join(", ")))?;
    let default = default_of(s, kind, at)?;
    let when = optional_text(s.get("when"), &format!("{at}.when"))?;
    if when.as_deref().is_some_and(|w| !super::when::readable(w)) {
        return Err(format!(
            "{at}.when must be a when clause: \"key\", \"!key\", \"key == value\", joined with && or ||."
        ));
    }
    let min = number(s.get("min"), &format!("{at}.min"))?;
    let max = number(s.get("max"), &format!("{at}.max"))?;
    let options = if kind == SettingType::Enum {
        let options = list(s.get("options"), &format!("{at}.options"))?
            .iter()
            .enumerate()
            .map(|(i, o)| {
                let at = format!("{at}.options[{i}]");
                let opt = object(o, &at)?;
                Ok(SettingOption {
                    value: text(opt.get("value"), &format!("{at}.value"))?,
                    label: text(opt.get("label"), &format!("{at}.label"))?,
                })
            })
            .collect::<Read<Vec<_>>>()?;
        if !options
            .iter()
            .any(|o| Some(&SettingDefault::Text(o.value.clone())) == default.as_ref())
        {
            return Err(format!("{at}.default must be one of its options."));
        }
        Some(options)
    } else {
        None
    };
    if let Some(SettingDefault::Number(n)) = default {
        if min.is_some_and(|m| n < m) || max.is_some_and(|m| n > m) {
            return Err(format!("{at}.default must be within min and max."));
        }
    }
    let number_kind = kind == SettingType::Number;
    Ok(SettingContribution {
        key: text(s.get("key"), &format!("{at}.key"))?,
        r#type: kind,
        default,
        title: text(s.get("title"), &format!("{at}.title"))?,
        description: optional_text(s.get("description"), &format!("{at}.description"))?,
        group: optional_text(s.get("group"), &format!("{at}.group"))?,
        when,
        options,
        multiline: (kind == SettingType::Text && s.get("multiline") == Some(&Value::Bool(true)))
            .then_some(true),
        min: min.filter(|_| number_kind),
        max: max.filter(|_| number_kind),
        command: if kind == SettingType::Button {
            Some(text(s.get("command"), &format!("{at}.command"))?)
        } else {
            None
        },
    })
}
