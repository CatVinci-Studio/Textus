//! The tools that reach past the document: comments, skills, memory, and
//! the project folder's files.

use super::*;

pub(crate) const ADD_COMMENT_TOOL_NAME: &str = "add_comment";
pub(super) const COMMENT_ADDED: &str = "Comment added";

/// Feedback pinned to a passage instead of an edit to it. Changes nothing; its
/// block is checked like propose_edit's so the card's "locate" lands on it.
/// Ok when the comment is added, Err with what the model has to answer.
pub(super) fn add_comment(ctx: &ToolContext, arguments: &str) -> Result<Proposed, String> {
    let parsed: serde_json::Value = serde_json::from_str(arguments).unwrap_or_default();
    let comment = parsed.get("comment").and_then(|v| v.as_str()).unwrap_or("");
    if comment.trim().is_empty() {
        return Err("`comment` is required - the feedback itself.".to_string());
    }
    crate::ai::doc_blocks::check_target(ctx.document, &parsed)?;
    Ok(format!("{COMMENT_ADDED} - the user sees it with a button that jumps to the passage. Don't repeat it in your reply.").into())
}

pub(super) const USE_SKILL_TOOL_NAME: &str = "use_skill";

/// Returns a skill's full instructions on demand, with its declared
/// reference-pack sections; the system prompt carries only names and
/// descriptions. A pack loads by name too (`standards-fr#dialogue`).
pub(super) fn use_skill(ctx: &ToolContext, arguments: &str) -> String {
    let name = serde_json::from_str::<serde_json::Value>(arguments)
        .ok()
        .and_then(|v| {
            v.get("name")
                .and_then(|n| n.as_str())
                .map(|s| s.trim().to_string())
        })
        .unwrap_or_default();

    let skill = ctx.skills.iter().find(|s| s.name == name);
    match skill {
        Some(skill) if skill.invocation == Invocation::UserOnly => format!(
            "The skill `{name}` runs only when the user types /{name}. Handle this request without it."
        ),
        Some(skill) => format!(
            "Instructions for skill `{name}` - follow them for this request:\n\n{}",
            builtin::expand_skill(
                skill,
                ctx.document,
                ctx.ui_language,
                "",
                builtin::chosen_profile(ctx.conventions, ctx.document).as_deref(),
            )
        ),
        None if name == crate::ai::agent::APP_GUIDE => format!(
            "The app guide - answer from it:\n\n{}",
            crate::ai::agent::app_guide()
        ),
        None => match builtin::load_reference(&name, ctx.document, ctx.ui_language) {
            Some(text) => format!("Reference `{name}` - apply it to this request:\n\n{text}"),
            None => {
                let available: Vec<&str> = ctx
                    .skills
                    .iter()
                    .filter(|s| s.offered_to_model())
                    .map(|s| s.name.as_str())
                    .collect();
                format!(
                    "No skill named `{name}`. Available skills: {}. Reference packs: {} (add #section for one section).",
                    available.join(", "),
                    builtin::reference_pack_names().join(", ")
                )
            }
        },
    }
}

pub(crate) const READ_FILE_TOOL_NAME: &str = "read_file";

/// How much of the project the listing shows: enough for reference material,
/// small enough that a huge folder can't blow up the prompt.
pub(super) const MAX_LISTED_FILES: usize = 200;
pub(super) const SEARCH_FILES_TOOL_NAME: &str = "search_files";
pub(super) const FIND_FILES_TOOL_NAME: &str = "find_files";
pub(crate) const SEARCH_REFERENCES_TOOL_NAME: &str = "search_references";

/// search_references, when the project folder `root` has a references
/// folder to search.
pub(crate) fn references_tool<'a>(root: Option<&std::path::Path>) -> Option<Tool<'a>> {
    root.filter(|root| root.join(crate::ai::project::REFERENCES_DIR).is_dir())?;
    Some(Tool {
        spec: ToolSpec {
            name: SEARCH_REFERENCES_TOOL_NAME.into(),
            description: format!("Search the user's reference library - the papers, books, reports and notes in the project's `{}/` folder - for the passages that best answer a question, ranked by relevance. Pass the words the sources would use; several words are fine and the best passages contain most of them. Each result is `path:first-last` and the passage: cite the source by its file name, and read_file with start_line and end_line for more around it. Prefer it to search_files for research in the references; search_files finds one exact phrase anywhere in the project.", crate::ai::project::REFERENCES_DIR).into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "What the passages should be about, in the sources' own words"
                    }
                },
                "required": ["query"],
            }),
        },
        access: Access::ReadOnly,
        modes: EVERY_MODE,
        run: Run::Text(search_references),
    })
}

fn search_references(ctx: &ToolContext, arguments: &str) -> String {
    let Some(root) = ctx.root else {
        return "There is no project folder, so there are no references to search.".to_string();
    };
    crate::ai::project::search_references(root, &path_argument(arguments, "query"))
}

/// The project folder's files the tools can read, images marked: find_files
/// with no name.
fn list_files(ctx: &ToolContext, root: &std::path::Path) -> String {
    let walked = crate::ai::project::walk_readable_files(root, ctx.sees_images);
    let files = walked.files;
    if files.is_empty() {
        return "The project folder has no files to read.".to_string();
    }
    let mut lines: Vec<String> = files
        .iter()
        .take(MAX_LISTED_FILES)
        .map(|rel| crate::ai::project::listed(rel))
        .collect();
    if files.len() > MAX_LISTED_FILES || walked.truncated {
        let more = files.len().saturating_sub(MAX_LISTED_FILES);
        let more = if walked.truncated {
            format!("{more} or more")
        } else {
            more.to_string()
        };
        lines.push(format!(
            "... ({more} more - use find_files for a file by name, search_files for words inside files)"
        ));
    }
    lines.join("\n")
}

pub(super) fn path_argument(arguments: &str, key: &str) -> String {
    serde_json::from_str::<serde_json::Value>(arguments)
        .ok()
        .and_then(|v| v.get(key).and_then(|p| p.as_str()).map(str::to_string))
        .unwrap_or_default()
}

/// Reads a text file or document from inside the project folder, whole or a
/// line range, or shows an image to a model that sees them.
pub(super) fn read_file(ctx: &ToolContext, arguments: &str) -> ToolOutput {
    // find_files marks images "(image)"; a model may copy it.
    let path = path_argument(arguments, "path");
    let path = path.trim().trim_end_matches("(image)").trim_end();
    let Some(root) = folder_of(ctx, path) else {
        return NO_FILES.to_string().into();
    };
    let is_image = crate::ai::project::file_kind(std::path::Path::new(path))
        == Some(crate::ai::project::FileKind::Image);
    if is_image && ctx.sees_images {
        return view_image(root, path);
    }
    let args: serde_json::Value = serde_json::from_str(arguments).unwrap_or_default();
    let line = |key: &str| args.get(key).and_then(|v| v.as_u64()).map(|n| n as usize);
    let range = crate::ai::project::LineRange {
        start: line("start_line"),
        end: line("end_line"),
    };
    let text = match crate::ai::project::read_part(root, path, range) {
        Ok(text) => text,
        // Refused (outside the folder, hidden) or unread: nothing of it.
        Err(err) => return err.into(),
    };
    // What it left waiting there: its revisions, a change that met edits.
    // Named from the folder as the editor names it, as file changes are.
    let file = root.join(path.trim_start_matches('@'));
    match crate::ai::kept_proposals::waiting_note(&file) {
        Some(note) => format!("{text}\n\n{note}").into(),
        None => text.into(),
    }
}

/// An image from the project folder, for a model that sees images
/// (ToolContext::sees_images).
fn view_image(root: &std::path::Path, path: &str) -> ToolOutput {
    match crate::ai::project::read_image(root, path) {
        Ok(image) => ToolOutput {
            text: format!("Here is `{}` ({}).", image.name, image.mime),
            images: vec![image],
            ..ToolOutput::default()
        },
        Err(err) => err.into(),
    }
}

/// Finds which project files mention something - the cross-file companion
/// to search_document.
pub(super) fn search_files(ctx: &ToolContext, arguments: &str) -> String {
    let query = path_argument(arguments, "query");
    in_each_folder(ctx, |root| crate::ai::project::search(root, &query))
}

/// Finds project files by name, cheaper for the model than listing everything,
/// or with no name lists them.
pub(super) fn find_files(ctx: &ToolContext, arguments: &str) -> String {
    let name = path_argument(arguments, "name");
    in_each_folder(ctx, |root| {
        if name.trim().is_empty() {
            list_files(ctx, root)
        } else {
            crate::ai::project::find(root, &name, ctx.sees_images)
        }
    })
}

const NO_FILES: &str = "There is no project folder for this document (it hasn't been saved, or its folder is too broad to use) and nothing is attached, so there are no files to read.";

/// The folder `path` is in: the conversation's scratch folder for
/// `attached/...`, else the project folder.
fn folder_of<'a>(ctx: &ToolContext<'a>, path: &str) -> Option<&'a std::path::Path> {
    let attached = path
        .trim_start_matches(['@', '/'])
        .strip_prefix(crate::ai::scratch::ATTACHED)
        .is_some_and(|rest| rest.starts_with('/'));
    if attached {
        ctx.scratch
    } else {
        ctx.root
    }
}

/// `run` over the project folder and the attached files, each answer under
/// its own heading when there are both.
fn in_each_folder(ctx: &ToolContext, run: impl Fn(&std::path::Path) -> String) -> String {
    match (ctx.root, ctx.scratch) {
        (Some(root), Some(scratch)) => format!(
            "In the project folder:\n{}\n\nIn the attached files:\n{}",
            run(root),
            run(scratch)
        ),
        (Some(folder), None) | (None, Some(folder)) => run(folder),
        (None, None) => NO_FILES.to_string(),
    }
}
