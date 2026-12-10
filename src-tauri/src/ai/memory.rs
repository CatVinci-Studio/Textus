//! The window's calls into `ai::memory`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod commands;

#[allow(unused_imports)]
use crate::ai::project::{read_library, LibraryEntry};
#[allow(unused_imports)]
use crate::ai::workspace::{
    global_agent_dir, project_dir, project_root, safe_file_stem, split_frontmatter,
    strip_html_comments,
};
#[allow(unused_imports)]
pub(crate) use ::ai::memory::*;
#[allow(unused_imports)]
pub(crate) use commands::*;
#[allow(unused_imports)]
pub(crate) use forgotten::Forgotten;
#[allow(unused_imports)]
use serde::{Deserialize, Serialize};
#[allow(unused_imports)]
use std::collections::BTreeMap;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};
