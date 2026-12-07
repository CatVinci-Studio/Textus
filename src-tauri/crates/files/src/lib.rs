//! Textus's files, without the app: writing a file so it is whole or
//! untouched (`atomic`), the model of what is on disk and the one stream
//! of what changed there (`disk`), walking a folder as its ignore rules
//! say (`walk`), and other formats read as Markdown (`extract`). Nothing
//! here knows Tauri: the app says how its windows are reached when it
//! starts the hub (`disk::hub::start`).

pub mod atomic;
pub mod disk;
pub mod document_types;
pub mod errors;
pub mod excerpt;
pub mod extract;
pub mod frontmatter;
pub mod ids;
pub mod json_file;
pub mod locks;
pub mod media;
pub mod network_fs;
pub mod own;
pub mod runtime;
pub mod slow_reads;
pub mod spawn;
pub mod trash_place;
pub mod walk;
