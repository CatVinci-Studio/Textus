//! Textus's files, without the app: writing a file so it is whole or
//! untouched (`atomic`), the model of what is on disk and the one stream
//! of what changed there (`disk`), walking a folder as its ignore rules
//! say (`walk`), and other formats read as Markdown (`extract`). Nothing
//! here knows Tauri: the app says how its windows are reached when it
//! starts the hub (`disk::hub::start`).

/// The app's version (build.rs reads it from the app's Cargo.toml), for
/// every library: their own CARGO_PKG_VERSION is the library's.
pub const APP_VERSION: &str = env!("TEXTUS_VERSION");

pub mod atomic;
pub mod conventions;
pub mod disk;
pub mod document_types;
pub mod drafts;
pub mod errors;
pub mod excerpt;
pub mod extract;
pub mod folder;
pub mod fonts;
pub mod frontmatter;
pub mod fs;
pub mod host;
pub mod ids;
pub mod json_file;
pub mod link_root;
pub mod linked_file;
pub mod links;
pub mod locks;
pub mod media;
pub mod network_fs;
pub mod own;
pub mod own_documents;
pub mod picture_size;
pub mod programs;
pub mod recents;
pub mod runtime;
pub mod settings;
pub mod slow_reads;
pub mod spawn;
pub mod text_encoding;
pub mod trash_place;
pub mod tree_create;
pub mod tree_ops;
pub mod undo_files;
pub mod vault;
pub mod walk;
pub mod word_import;
pub mod workspace;
