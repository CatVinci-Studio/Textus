//! The backend's caches of what is on disk - the vault's file index, the
//! folders' ignore rules - kept until the disk hub says what they hold
//! changed, never for a while: one place tells them all.

use std::path::Path;

/// Something changed at `path`; `entries`: an entry came, went or was
/// renamed there (not only its contents written).
pub(crate) fn changed(path: &Path, entries: bool) {
    crate::walk::forget_rules_at(path);
    if entries {
        crate::commands::vault::forget_index_under(path);
    }
}

/// Anything may have changed: the window came back from another app, whose
/// changes outside what the hub follows nothing reports, or the system
/// lost track.
pub(crate) fn everything() {
    crate::walk::forget_all_rules();
    crate::commands::vault::forget_all_indexes();
}
