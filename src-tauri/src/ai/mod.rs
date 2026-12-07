//! The window's calls into `ai`: each hands over what it was given
//! and gives back the answer.

pub(crate) mod agent;
pub(crate) mod cancel;
pub(crate) mod catalog;
pub(crate) mod client;
pub(crate) mod doc_title;
pub(crate) mod file_changes;
pub(crate) mod images;
pub(crate) mod kept_proposals;
pub(crate) mod memory;
pub(crate) mod next_message;
pub(crate) mod paper;
pub(crate) mod project;
pub(crate) mod steer;
pub(crate) mod web;
pub(crate) mod workspace;

#[cfg(test)]
mod live_eval;

#[allow(unused_imports)]
pub(crate) use ::ai::*;
