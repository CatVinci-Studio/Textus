//! The plugin API's file calls beyond plain reads and writes (details, a
//! no-overwrite create, a read-then-write that never loses a change), and the
//! plugin's secrets. Each is checked against `state.json`.

use super::access::{granted_path, FsEntry};
use super::{require_id, state};
use ::files::text_encoding::TextEncoding;
use serde::Serialize;
use std::collections::BTreeMap;

/// The file at `path`, or None when nothing is there.
pub async fn plugin_fs_stat(
    id: String,
    root: String,
    path: String,
) -> Result<Option<FsEntry>, String> {
    let path = granted_path(&id, "files.read", &root, &path)?;
    let Ok(meta) = tokio::fs::metadata(&path).await else {
        return Ok(None);
    };
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    Ok(Some(FsEntry::of(name, &path, &meta)))
}

/// A new file holding `text`, and the folders it is in; refused when
/// something is there already.
pub async fn plugin_fs_create(
    id: String,
    root: String,
    path: String,
    text: String,
) -> Result<(), String> {
    let path = granted_path(&id, "files.write", &root, &path)?;
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| e.to_string())?;
    }
    // create_new: the check and the creation are one step, so two plugins making
    // the same note can't both win.
    use tokio::io::AsyncWriteExt;
    let mut file = tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .await
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => {
                format!("{} is already there.", path.display())
            }
            _ => e.to_string(),
        })?;
    file.write_all(text.as_bytes())
        .await
        .map_err(|e| e.to_string())?;
    file.flush().await.map_err(|e| e.to_string())?;
    ::files::disk::hub::announce(&[&path]);
    Ok(())
}

/// What a read for a change hands over: the text, and a token naming that
/// version of the file (its `disk::version::Version`, as the app's own saves
/// compare it, and its encoding when not UTF-8), which the write gives back.
#[derive(Serialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct VersionedText {
    text: String,
    token: String,
}

/// The token of a file that isn't there yet: a write over it succeeds only
/// while it still isn't.
const ABSENT: &str = "absent";

/// Between a token's version and its encoding: never in a version.
const ENCODED_IN: char = '~';

fn token_of(version: &::files::disk::version::Version, encoding: TextEncoding) -> String {
    match encoding {
        TextEncoding::Utf8 => version.as_token().to_string(),
        other => format!("{}{ENCODED_IN}{}", version.as_token(), other.name()),
    }
}

/// A token's version and the encoding its text is written back in.
fn parse_token(token: &str) -> (&str, TextEncoding) {
    match token.split_once(ENCODED_IN) {
        Some((version, name)) => (version, TextEncoding::named(name).unwrap_or_default()),
        None => (token, TextEncoding::Utf8),
    }
}

/// A text file and its version; "" and the absent token when it isn't
/// there yet.
pub async fn plugin_fs_read_versioned(
    id: String,
    root: String,
    path: String,
) -> Result<VersionedText, String> {
    let path = granted_path(&id, "files.read", &root, &path)?;
    if tokio::fs::metadata(&path)
        .await
        .is_ok_and(|m| m.len() > super::access::MAX_READ_BYTES)
    {
        return Err(::files::errors::error("fileTooBig"));
    }
    tokio::task::spawn_blocking(move || read_versioned(&path))
        .await
        .map_err(|e| e.to_string())?
}

fn read_versioned(path: &std::path::Path) -> Result<VersionedText, String> {
    match ::files::disk::documents::read_now(path) {
        Ok(read) => Ok(VersionedText {
            text: read.text,
            token: token_of(&read.version, read.encoding),
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(VersionedText {
            text: String::new(),
            token: ABSENT.to_string(),
        }),
        Err(e) => Err(e.to_string()),
    }
}

/// Writes `text` only if the file is still the version `token` names:
/// false, and nothing written, when it changed since it was read. The
/// app's own guarded write (`disk::documents::write_now`): compared right
/// before the rename.
pub async fn plugin_fs_write_if(
    id: String,
    root: String,
    path: String,
    text: String,
    token: String,
) -> Result<bool, String> {
    let path = granted_path(&id, "files.write", &root, &path)?;
    tokio::task::spawn_blocking(move || write_if(&path, &text, &token))
        .await
        .map_err(|e| e.to_string())?
}

fn write_if(path: &std::path::Path, text: &str, token: &str) -> Result<bool, String> {
    use ::files::disk::{documents::Written, version::DiskState, version::Version};
    let (version, encoding) = parse_token(token);
    let expected = if version == ABSENT {
        if DiskState::of(path) != DiskState::Gone {
            return Ok(false);
        }
        None
    } else {
        Some(Version::from_token(version))
    };
    let written = ::files::disk::documents::write_now(path, text, encoding, expected.as_ref())
        .map_err(|e| e.to_string())?;
    Ok(matches!(written, Written::Saved { .. }))
}

#[cfg(test)]
mod versioned_tests {
    use super::*;

    #[test]
    fn a_plugin_writes_only_over_the_version_it_read() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.md");
        let absent = read_versioned(&file).unwrap();
        assert_eq!(absent.token, ABSENT);
        assert!(write_if(&file, "one", &absent.token).unwrap());
        // Made meanwhile: the absent token no longer holds.
        assert!(!write_if(&file, "again", &absent.token).unwrap());
        let read = read_versioned(&file).unwrap();
        assert_eq!(read.text, "one");
        // Another app writes the same length: a hash would still differ,
        // and so does the version.
        ::files::atomic::write_sync(&file, "two").unwrap();
        assert!(!write_if(&file, "mine", &read.token).unwrap());
        let read = read_versioned(&file).unwrap();
        assert!(write_if(&file, "mine", &read.token).unwrap());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "mine");
    }

    #[test]
    fn a_plugin_writes_a_gbk_file_back_in_its_encoding() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.md");
        // GBK's bytes, which GB18030 shares.
        let gbk = ::files::text_encoding::encode("中文", TextEncoding::Gb18030).unwrap();
        std::fs::write(&file, &gbk).unwrap();
        let read = read_versioned(&file).unwrap();
        assert_eq!(read.text, "中文");
        assert!(write_if(&file, "中文，改过", &read.token).unwrap());
        let gb = ::files::text_encoding::encode("中文，改过", TextEncoding::Gb18030).unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), gb);
    }
}

/// Where plugins' secrets are kept, in the app's config folder.
pub const SECRETS_FILE: &str = "plugin_secrets.json";

type Secrets = BTreeMap<String, BTreeMap<String, String>>;

/// Every plugin's secrets, in one owner-only file apart from settings and storage.
fn secrets_path() -> Result<std::path::PathBuf, String> {
    let dir = ::files::own::config()?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(SECRETS_FILE))
}

fn read_secrets() -> Result<Secrets, String> {
    ::files::json_file::read_store(&secrets_path()?)
}

fn write_secrets(secrets: &Secrets) -> Result<(), String> {
    let json = serde_json::to_string(secrets).map_err(|e| e.to_string())?;
    ::files::atomic::write_secret_sync(&secrets_path()?, json).map_err(|e| e.to_string())
}

/// One of the plugin's own secrets; it needs no permission, and reaches no
/// other plugin's.
pub fn plugin_secret_get(id: String, key: String) -> Result<Option<String>, String> {
    require_id(&id)?;
    if !state::read().runs(&id) {
        return Err(format!("{id} is turned off."));
    }
    Ok(read_secrets()?.get(&id).and_then(|s| s.get(&key)).cloned())
}

/// One read-change-write of the secrets file at a time: two saves at once
/// would each write over the other's.
static SECRETS_WRITING: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Keeps a secret of the plugin's; `None` forgets it.
pub fn plugin_secret_set(id: String, key: String, value: Option<String>) -> Result<(), String> {
    require_id(&id)?;
    if !state::read().runs(&id) {
        return Err(format!("{id} is turned off."));
    }
    if key.is_empty() || key.len() > 200 {
        return Err("A secret's key is 1 to 200 characters.".into());
    }
    let _one = SECRETS_WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let mut secrets = read_secrets()?;
    match value {
        Some(value) => {
            secrets.entry(id).or_default().insert(key, value);
        }
        None => {
            if let Some(own) = secrets.get_mut(&id) {
                own.remove(&key);
                if own.is_empty() {
                    secrets.remove(&id);
                }
            }
        }
    }
    write_secrets(&secrets)
}

/// An uninstalled plugin's secrets go with it.
pub fn forget_secrets(id: &str) -> Result<(), String> {
    let _one = SECRETS_WRITING.lock().unwrap_or_else(|e| e.into_inner());
    let mut secrets = read_secrets()?;
    if secrets.remove(id).is_some() {
        write_secrets(&secrets)?;
    }
    Ok(())
}

/// An Obsidian vault's own settings file, `<vault>/.obsidian/<name>`, as
/// text; None when it isn't there. The one hidden folder plugins may read
/// from, and only a file at its top: a plugin's saved data lives deeper
/// (plugins/<id>/data.json) and holds its tokens.
pub async fn plugin_app_settings(
    id: String,
    vault: String,
    name: String,
) -> Result<Option<String>, String> {
    if !super::state::read().allows(&id, "files.read") {
        return Err(super::access::refused(&id, "files.read"));
    }
    if !settings_file_name(&name) {
        return Err(format!("{name} isn't a settings file's name."));
    }
    let path = super::access::inside(
        std::path::Path::new(&vault),
        &std::path::Path::new(".obsidian").join(&name),
    )?;
    super::access::require_not_app_data(&path)?;
    match tokio::fs::read(&path).await {
        Ok(bytes) if bytes.len() as u64 <= super::access::MAX_READ_BYTES => {
            ::files::text_encoding::decode_or_error(&bytes)
                .map(|(text, _)| Some(text))
                .map_err(|e| e.to_string())
        }
        Ok(_) => Err(::files::errors::error("fileTooBig")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// Obsidian plugins whose settings hold folders and templates, never a
/// token, so a plugin doing the same job may follow them.
const SHARED_PLUGIN_SETTINGS: [&str; 2] = [
    "obsidian-zotero-desktop-connector",
    "obsidian-citation-plugin",
];

/// A file's name at the top of the settings folder (no folders, nothing
/// hidden), or the data.json of a plugin whose settings are shared.
fn settings_file_name(name: &str) -> bool {
    if let Some(id) = name
        .strip_prefix("plugins/")
        .and_then(|rest| rest.strip_suffix("/data.json"))
    {
        return SHARED_PLUGIN_SETTINGS.contains(&id);
    }
    !name.is_empty()
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
}

#[cfg(test)]
mod app_settings_tests {
    #[test]
    fn only_a_file_at_the_settings_folders_top_is_named() {
        assert!(super::settings_file_name("bookmarks.json"));
        assert!(!super::settings_file_name("plugins/x/data.json"));
        assert!(super::settings_file_name(
            "plugins/obsidian-citation-plugin/data.json"
        ));
        assert!(!super::settings_file_name(
            "plugins/obsidian-citation-plugin/../x/data.json"
        ));
        assert!(!super::settings_file_name("../.env"));
        assert!(!super::settings_file_name(".hidden"));
        assert!(!super::settings_file_name(""));
    }
}
