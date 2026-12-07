//! Rename and delete for the iPhone's document list, inside the app's own
//! Documents folder. Every path is checked to lie inside Documents first.

use std::path::{Path, PathBuf};
use tokio::fs;

/// `path` checked to be strictly inside `docs` (the Documents folder).
/// `must_exist` false checks the parent instead, for a path about to be created.
fn inside_documents(docs: &Path, path: &str, must_exist: bool) -> Result<PathBuf, String> {
    let docs = docs.canonicalize().map_err(|e| e.to_string())?;
    let path = Path::new(path);
    let resolved = if must_exist {
        path.canonicalize().map_err(|e| e.to_string())?
    } else {
        let parent = path.parent().ok_or("No parent folder")?;
        let name = path.file_name().ok_or("No file name")?;
        parent.canonicalize().map_err(|e| e.to_string())?.join(name)
    };
    if resolved == docs || !resolved.starts_with(&docs) {
        return Err(crate::errors::error("outsideDocuments"));
    }
    Ok(resolved)
}

/// Renames in place (same folder). Returns the new path.
pub async fn rename(docs: &Path, path: String, name: String) -> Result<String, String> {
    crate::ids::typed_name(&name)?;
    let from = inside_documents(docs, &path, true)?;
    let to = from.with_file_name(name.trim());
    let to = inside_documents(docs, &to.to_string_lossy(), false)?;
    if fs::try_exists(&to).await.unwrap_or(false) {
        return Err(crate::errors::error("exists"));
    }
    fs::rename(&from, &to).await.map_err(|e| e.to_string())?;
    Ok(to.to_string_lossy().to_string())
}

/// Deletes a document. There is no Trash in an app's sandbox, so the
/// frontend confirms first. Files only: the list never shows a folder.
pub async fn delete(docs: &Path, path: String) -> Result<(), String> {
    let target = inside_documents(docs, &path, true)?;
    if fs::metadata(&target)
        .await
        .map_err(|e| e.to_string())?
        .is_dir()
    {
        return Err(crate::errors::error("notDocument"));
    }
    fs::remove_file(&target).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn only_a_document_inside_documents_is_renamed_or_deleted() {
        let tmp = tempfile::tempdir().unwrap();
        let docs = tmp.path().join("Documents");
        std::fs::create_dir_all(docs.join("kept")).unwrap();
        let (a, out) = (docs.join("a.md"), tmp.path().join("out.md"));
        std::fs::write(&a, "x").unwrap();
        std::fs::write(&out, "x").unwrap();
        let text = |p: &Path| p.to_string_lossy().to_string();

        assert!(rename(&docs, text(&out), "b.md".into()).await.is_err());
        assert!(delete(&docs, text(&out)).await.is_err());
        assert!(delete(&docs, text(&docs.join("kept"))).await.is_err());

        let b = rename(&docs, text(&a), "b.md".into()).await.unwrap();
        assert!(Path::new(&b).is_file() && !a.exists());
        std::fs::write(&a, "x").unwrap();
        assert!(rename(&docs, text(&a), "b.md".into()).await.is_err());
        delete(&docs, b.clone()).await.unwrap();
        assert!(!Path::new(&b).exists() && out.exists());
    }
}
