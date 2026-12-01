//! The JSON a manifest is read from, checked piece by piece; each error
//! names where, in English, for the plugin's author (Settings shows it as is).

use serde_json::{Map, Value};

pub type Json = Map<String, Value>;
pub type Read<T> = Result<T, String>;

pub fn object<'a>(value: &'a Value, what: &str) -> Read<&'a Json> {
    value
        .as_object()
        .ok_or_else(|| format!("{what} must be an object."))
}

/// An object, or an empty one when left out.
pub fn object_or_empty<'a>(value: Option<&'a Value>, what: &str) -> Read<&'a Json> {
    static EMPTY: std::sync::LazyLock<Json> = std::sync::LazyLock::new(Map::new);
    value.map_or(Ok(&EMPTY), |v| object(v, what))
}

/// A list, or none at all.
pub fn list<'a>(value: Option<&'a Value>, what: &str) -> Read<&'a [Value]> {
    match value {
        None => Ok(&[]),
        Some(Value::Array(items)) => Ok(items),
        Some(_) => Err(format!("{what} must be a list.")),
    }
}

/// A string with something in it.
pub fn text(value: Option<&Value>, what: &str) -> Read<String> {
    match value.and_then(Value::as_str) {
        Some(s) if !s.trim().is_empty() => Ok(s.to_string()),
        _ => Err(format!("{what} must be a string.")),
    }
}

/// Like `text`, but it may be left out.
pub fn optional_text(value: Option<&Value>, what: &str) -> Read<Option<String>> {
    value.map(|v| text(Some(v), what)).transpose()
}

/// Like `optional_text`, but empty when left out.
pub fn text_or_empty(value: Option<&Value>, what: &str) -> Read<String> {
    Ok(optional_text(value, what)?.unwrap_or_default())
}

pub fn number(value: Option<&Value>, what: &str) -> Read<Option<f64>> {
    match value {
        None => Ok(None),
        Some(v) => v
            .as_f64()
            .map(Some)
            .ok_or_else(|| format!("{what} must be a number.")),
    }
}

/// `true` or `false`, false when left out.
pub fn flag(value: Option<&Value>, what: &str) -> Read<bool> {
    match value {
        None => Ok(false),
        Some(Value::Bool(b)) => Ok(*b),
        Some(_) => Err(format!("{what} must be true or false.")),
    }
}

/// Each entry of the list at `key` of `c`, read by `read` with where it is.
pub fn each<T>(c: &Json, key: &str, mut read: impl FnMut(&Json, &str) -> Read<T>) -> Read<Vec<T>> {
    let base = format!("contributes.{key}");
    list(c.get(key), &base)?
        .iter()
        .enumerate()
        .map(|(i, x)| {
            let at = format!("{base}[{i}]");
            read(object(x, &at)?, &at)
        })
        .collect()
}

/// Each string of the list `value`, as `text` reads it.
pub fn texts(value: Option<&Value>, at: &str) -> Read<Vec<String>> {
    list(value, at)?
        .iter()
        .enumerate()
        .map(|(j, v)| text(Some(v), &format!("{at}[{j}]")))
        .collect()
}

/// Whether `pattern` compiles as JavaScript compiles it, with the unicode
/// flag: the window runs it (`new RegExp(pattern, "u")`).
pub fn js_regex(pattern: &str) -> bool {
    regress::Regex::with_flags(pattern, "u").is_ok()
}
