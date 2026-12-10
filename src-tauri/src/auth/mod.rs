//! The window's calls into `ai::auth`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod claude;
pub(crate) mod custom_endpoint;
pub(crate) mod keys;
pub(crate) mod openai_codex;

#[allow(unused_imports)]
pub(crate) use ::ai::auth::*;
