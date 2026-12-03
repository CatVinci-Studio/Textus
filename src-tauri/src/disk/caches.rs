//! The backend's caches of what is on disk - the vault's file index, the
//! folders' ignore rules, their conventions, a search's files, the plugins'
//! index of the documents - kept until the disk hub says what they hold
//! changed, never for a while: one place tells them all.

use std::path::{Path, PathBuf};

/// Something changed at `path`; `entries`: an entry came, went or was
/// renamed there (not only its contents written).
pub(crate) fn changed(path: &Path, entries: bool) {
    crate::walk::forget_rules_at(path);
    crate::conventions::forget_at(path);
    crate::commands::folder::forget_searches_under(path);
    crate::plugins::metadata::changed(path, entries);
    if entries {
        crate::commands::vault::forget_index_under(path);
    }
}

/// The system lost track: anything may have changed.
pub(crate) fn everything() {
    crate::walk::forget_all_rules();
    crate::conventions::forget();
    crate::commands::folder::forget_searches_outside(&[]);
    crate::commands::vault::forget_all_indexes();
    crate::plugins::metadata::forget_outside(&[]);
}

/// A window came back from another app: what nothing reports may have
/// changed - the ignore rules above the folders followed, and each vault
/// not inside a folder the system reports whole (`reported`).
pub(crate) fn unreported(reported: &[PathBuf]) {
    crate::walk::forget_all_rules();
    crate::conventions::forget();
    crate::commands::folder::forget_searches_outside(reported);
    crate::commands::vault::forget_indexes_outside(reported);
    crate::plugins::metadata::forget_outside(reported);
}
