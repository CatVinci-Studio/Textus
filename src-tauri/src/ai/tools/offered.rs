//! The built-in tools a request offers, by mode and by what it has to
//! work on (skills, a project folder, memory, sight), with what each tells
//! the model.

use super::*;

/// propose_edit as General mode offers it: every action.
pub(crate) const PROPOSE_EDIT_DESCRIPTION: &str = "Propose edits to the document. Each lands as the user set it - a revision they accept or reject, or written straight in (their message says so). Every edit of the reply goes in this one call's `edits`, one item per distinct edit, in document order. For each, pick the action that matches the intent: `replace` swaps `anchor` for `text`; `replace_selection` swaps the user's currently selected text (the <selected-text> block in their message; no `anchor` needed) for `text`; `insert_before`/`insert_after` add `text` around an untouched `anchor` - inside the paragraph when the anchor is a phrase or sentence within it (write `text` as words that read on from it - after a paragraph's last sentence, this continues the paragraph), as a new paragraph when the anchor is a whole block or `text` is block content (a heading, list, several paragraphs), and as a new line of the same table or list when the anchor is a whole row or list item line and `text` is another one; `delete` removes `anchor`; `append` adds `text` at the end of the document; `insert_at_cursor` adds `text` exactly where the user's cursor is (only when their message carries a <cursor> block showing it; no `anchor` needed). Name the place by ids: every block of the document (a paragraph, a heading, a whole list, a quote, a table, a code block, a picture) starts with its id, like `[#k3f9]`, and each sentence after a paragraph's first has its own, like `[#k3f9.2]` (the first sentence goes by the block's id). `block` takes an id - write it first, before anything else, so the user sees where the edit goes at once. To revise prose - reword, tighten, fix words in any sentences of a paragraph or of consecutive blocks, however long the run - send one `replace` with `block` (the first block), `last_block` (the last, for a run) and `sentences`: only the sentences you change, in document order, each `{id, text}` with the whole sentence as it should read (it may become two, or take in the next one's words while that one gets \"\"; \"\" takes a sentence out). Sentences you leave out stay exactly as they are - never repeat them. The user decides on each sentence by itself. `text` is for whole blocks: with a block's id, `replace` swaps the whole block for `text`, `delete` removes it, and `insert_before`/`insert_after` add `text` as a new block next to it; with a sentence's id, `insert_before`/`insert_after` add `text` inside the paragraph next to that sentence and `delete` removes the sentence. Use `replace` with `text` over a run (`block` to `last_block`) only when the sentences can't be kept apart: a translation, or a reorganisation that moves, merges or splits paragraphs. Pictures in the run stay as they are, written in `text` as they were: a text edit never changes or removes a picture. When the user asks for a picture to change too (its people, its scene, its style), redo it with generate_image by its block first, then propose the text, in the same reply - writing that you changed it is not changing it. `delete` by its block removes one. The ids aren't part of the text: never write them in `text`. Without `block` is only for text you proposed earlier that the user hasn't decided on, which has no id: then `anchor` quotes it verbatim, once.";

pub(crate) const FIND_FILES_DESCRIPTION: &str = "Find files in the project folder by name - text files, and PDF, Word, PowerPoint, spreadsheet, EPUB and RTF files (case-insensitive; every word must appear in the path, so \"chapter 3\" finds drafts/chapter-3.md). Markdown and plain-text documents come first. Leave `name` out to list every file, to see what reference material there is; then read_file.";

pub(crate) const FIND_FILES_DESCRIPTION_WITH_IMAGES: &str = "Find files in the project folder by name - text files, PDF, Word, PowerPoint, spreadsheet, EPUB and RTF files, and images, marked \"(image)\" (case-insensitive; every word must appear in the path, so \"chapter 3\" finds drafts/chapter-3.md). Markdown and plain-text documents come first. Leave `name` out to list every file, to see what reference material there is - notes, other chapters, pictures; then read_file.";

pub(crate) const READ_FILE_DESCRIPTION: &str = "Read a text file, or the text of a PDF, Word, PowerPoint, spreadsheet, EPUB or RTF file (as Markdown), from the project folder, by the relative path find_files or search_files shows. A long file comes back in parts: the answer says which lines of how many it shows and where to read on; pass start_line and end_line to read a part - say, a few dozen lines around a line search_files found.";

pub(crate) const READ_FILE_DESCRIPTION_WITH_IMAGES: &str = "Read a text file, or the text of a PDF, Word, PowerPoint, spreadsheet, EPUB or RTF file (as Markdown), from the project folder, by the relative path find_files or search_files shows - or look at an image there (PNG, JPEG, GIF or WebP, up to 6 MB: a map, a photo, a chart, a scanned page). A long file comes back in parts: the answer says which lines of how many it shows and where to read on; pass start_line and end_line to read a part - say, a few dozen lines around a line search_files found.";

/// The tools that work on the open document - reading it, checking it,
/// commenting on and editing it - in every mode any of them is offered in.
/// A helper with no document (a paper's researcher) is given none of them.
pub(super) fn document_tools<'a>() -> Vec<Tool<'a>> {
    let mut tools = vec![Tool {
            spec: ToolSpec {
                name: SEARCH_TOOL_NAME.into(),
                description: "Search the document for a word or phrase (case-insensitive). Returns each matching line with its line number and its block's id, for an edit to name.".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "query": {
                            "type": "string",
                            "description": "Text to search for in the document"
                        }
                    },
                    "required": ["query"],
                }),
            },
            access: Access::ReadOnly,
            modes: DOCUMENT_MODES,
            run: Run::Text(search_document),
        }, Tool {
            spec: ToolSpec {
                name: READ_DOCUMENT_TOOL_NAME.into(),
                description: "Read part of the document verbatim: a whole section by its heading (subsections included), or a range of lines from the outline. Use it before revising a passage you can't see in full. Each block comes back after its `[#id]`, as in the document section.".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "heading": {
                            "type": "string",
                            "description": "Heading text of the section to read (case-insensitive, partial match). Takes precedence over the line range."
                        },
                        "start_line": {
                            "type": "integer",
                            "description": "First line to read, 1-based (as in the outline and search results)."
                        },
                        "end_line": {
                            "type": "integer",
                            "description": "Last line to read, inclusive."
                        }
                    },
                }),
            },
            access: Access::ReadOnly,
            modes: DOCUMENT_MODES,
            run: Run::Text(read_document),
        }];

    // The rules engine's read-only tools: they judge the document and text
    // bound for it, so only the document modes have them.
    tools.push(Tool {
        spec: ToolSpec {
            name: CHECK_CONVENTIONS_TOOL_NAME.into(),
            description: "Check text against the document's writing conventions with a deterministic rules engine: punctuation and spacing (full-width marks in Chinese and Japanese, French no-break spaces, quotes, dashes, ellipses), numbers and dates, spelling lists, and consistency with the rest of the document, under the conventions profile in force (shown in the result). Pass `heading` or a line range for part of the document (default: all of it), or `text` to check a draft before you propose it. Returns findings grouped by rule with line numbers, the text, the fix and why. Use it to ground proofreading and convention fixes instead of guessing; it changes nothing.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "heading": {
                        "type": "string",
                        "description": "Heading text of the section to check (case-insensitive, partial match). Takes precedence over the line range."
                    },
                    "start_line": {
                        "type": "integer",
                        "description": "First line to check, 1-based."
                    },
                    "end_line": {
                        "type": "integer",
                        "description": "Last line to check, inclusive."
                    },
                    "text": {
                        "type": "string",
                        "description": "A draft (markdown) to check instead of the document, judged against the document's own conventions."
                    },
                    "strict": {
                        "type": "boolean",
                        "description": "Also report style hints (long sentences, wordy phrases, passive voice...). Default false."
                    }
                },
            }),
        },
        access: Access::ReadOnly,
        modes: DOCUMENT_MODES,
        run: Run::Text(check_conventions),
    });
    tools.push(Tool {
        spec: ToolSpec {
            name: MEASURE_TEXT_TOOL_NAME.into(),
            description: "Count text exactly for a length limit - never estimate a count yourself. Metrics: x_weighted (X, limit 280: URLs count 23, CJK characters and emoji 2), bluesky (300 graphemes and 3,000 bytes), threads (500), instagram (2,200, at most 5 hashtags), mastodon (500 by default), linkedin (3,000, fold near 140), wechat_title (32), wechat_digest (120), wechat_content, xhs_title (20), xhs_body (1,000), weibo, govuk_title (65), govuk_summary (160), zh_academic_title (25 字), and plain chars, words, cjk_chars, utf8_bytes. Without `metric` it returns the basic counts. Use it on the exact text before proposing anything that must fit a platform's limit, and give the count in your reply. Not for new text with a length the user asked for: propose that directly - propose_edit's result gives its size.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "text": {
                        "type": "string",
                        "description": "The exact text to count, as it will be posted or used."
                    },
                    "metric": {
                        "type": "string",
                        "enum": crate::ai::rules::measure::METRICS,
                        "description": "What to count, and against which limit."
                    }
                },
                "required": ["text"],
            }),
        },
        access: Access::ReadOnly,
        modes: DOCUMENT_MODES,
        run: Run::Text(measure_text),
    });

    // Comments change nothing, so every mode has them - feedback is most
    // often asked for in Review mode.
    tools.push(Tool {
        spec: ToolSpec {
            name: ADD_COMMENT_TOOL_NAME.into(),
            description: "Pin feedback to passages without changing them - for reviews and critique (\"what's weak here\", \"check this draft\"). Every point of the reply goes in this one call's `comments`, in document order: name the block each is about by its id as `block`, and quote `anchor` only for a few words inside that block it is about. The user sees each comment as a card that jumps to its passage, so keep your reply to a short overall summary.".into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "comments": {
                        "type": "array",
                        "description": "The points, one per passage (each word, when asked to gloss words), in document order",
                        "items": {
                            "type": "object",
                            "properties": {
                                "block": {
                                    "type": "string",
                                    "description": "The id shown before the block the comment is about, like `k3f9` from `[#k3f9]`"
                                },
                                "anchor": {
                                    "type": "string",
                                    "description": "Only for a few words inside that block: those words, verbatim. Left out, the comment is about the whole block."
                                },
                                "comment": {
                                    "type": "string",
                                    "description": "The feedback, in the user's language - specific and actionable"
                                },
                                "suggestion": {
                                    "type": "string",
                                    "description": "Only when the fix is a concrete rewrite: the anchor (or, without one, the whole block) as it should read, in markdown. The user can apply it in one click; leave it out for points that need the writer's own judgment."
                                }
                            },
                            "required": ["block", "comment"]
                        }
                    }
                },
                "required": ["comments"],
            }),
        },
        access: Access::Proposes,
        modes: DOCUMENT_MODES,
        run: Run::Proposes(add_comment),
    });

    // Review is structurally read-only: the model never receives the edit
    // tool, so a provider cannot accidentally ignore a prompt-only mode
    // instruction and create a proposal anyway.
    tools.push(Tool {
        spec: ToolSpec {
            name: PROPOSE_EDIT_TOOL_NAME.into(),
            description: PROPOSE_EDIT_DESCRIPTION.into(),
            parameters: json!({
                "type": "object",
                "properties": {
                    "edits": {
                        "type": "array",
                        "description": "Every edit of this reply, in document order",
                        "items": {
                            "type": "object",
                            "properties": {
                                "action": {
                                    "type": "string",
                                    "enum": super::edits::edit_actions(),
                                    "description": "What kind of edit this is"
                                },
                                "block": {
                                    "type": "string",
                                    "description": "The id the edit names, as the document shows it: a block's (`k3f9` for `[#k3f9]`) or a sentence's (`k3f9.2` for `[#k3f9.2]`). Write it first."
                                },
                                "last_block": {
                                    "type": "string",
                                    "description": "Only for a run of consecutive blocks: the id of the last of them, `block` being the first."
                                },
                                "sentences": {
                                    "type": "array",
                                    "description": "With `replace`: only the sentences of the passage that change, in document order. The others stay exactly as they are.",
                                    "items": {
                                        "type": "object",
                                        "properties": {
                                            "id": {
                                                "type": "string",
                                                "description": "The sentence's id (`k3f9.2`; a paragraph's first sentence is `k3f9`), or a whole non-prose block's id"
                                            },
                                            "text": {
                                                "type": "string",
                                                "description": "The whole sentence as it should read (markdown), or \"\" to take it out"
                                            }
                                        },
                                        "required": ["id", "text"]
                                    }
                                },
                                "text": {
                                    "type": "string",
                                    "description": "New content (markdown) for whole blocks or next to a sentence; not with `sentences`. Required for every action except `delete` and a `replace` with `sentences`."
                                },
                                "anchor": {
                                    "type": "string",
                                    "description": "Only without `block`: text you proposed earlier that the user hasn't decided on yet, quoted verbatim."
                                },
                                "reason": {
                                    "type": "string",
                                    "description": "One short sentence, in the language of your reply, on why this change - shown on the proposal card so the user can judge it at a glance (e.g. \"Cut the repeated point about cost\")."
                                }
                            },
                            "required": ["action"],
                        }
                    }
                },
                "required": ["edits"],
            }),
        },
        // What a joined edit made is recorded in its call (tools::joins).
        access: Access::ProposesInItsCall,
        modes: EDITING_MODES,
        run: Run::Proposes(propose_edit),
    });
    tools
}

/// The tools that work on the project rather than the document: skills and
/// the project folder's files. Each is only offered when there's something
/// for it to work on, or it would waste the model's steps reporting
/// "nothing there".
pub(super) fn project_tools<'a>(
    has_skills: bool,
    has_root: bool,
    sees_images: bool,
) -> Vec<Tool<'a>> {
    let mut tools = Vec::new();
    if has_skills {
        tools.push(Tool {
            spec: ToolSpec {
                name: USE_SKILL_TOOL_NAME.into(),
                description: "Load the full instructions of one of the available skills (listed in the system prompt), or a reference pack a skill names. Call this before following a skill whenever the user's request matches its description, or when the user invokes it by name.".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "name": {
                            "type": "string",
                            "description": "The skill's name, exactly as listed, or a reference pack such as standards-fr or standards-fr#dialogue"
                        }
                    },
                    "required": ["name"],
                }),
            },
            access: Access::ReadOnly,
            modes: EVERY_MODE,
            run: Run::Text(use_skill),
        });
    }

    if has_root {
        tools.push(Tool {
            spec: ToolSpec {
                name: FIND_FILES_TOOL_NAME.into(),
                description: if sees_images {
                    FIND_FILES_DESCRIPTION_WITH_IMAGES.into()
                } else {
                    FIND_FILES_DESCRIPTION.into()
                },
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "name": {
                            "type": "string",
                            "description": "Part of the file's name or path; left out, every file"
                        }
                    },
                }),
            },
            access: Access::ReadOnly,
            modes: EVERY_MODE,
            run: Run::Text(find_files),
        });
        tools.push(Tool {
            spec: ToolSpec {
                name: SEARCH_FILES_TOOL_NAME.into(),
                description: "Search every text file and document (PDF, Word, PowerPoint, spreadsheet, EPUB, RTF) in the project folder for a word or phrase (case-insensitive), however long the file. Returns `path:line: text` matches - use it to find where a character, term or fact appears across chapters and notes, then read_file with start_line and end_line around the match for its context.".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "query": {
                            "type": "string",
                            "description": "Text to search for"
                        }
                    },
                    "required": ["query"],
                }),
            },
            access: Access::ReadOnly,
            modes: EVERY_MODE,
            run: Run::Text(search_files),
        });
        tools.push(Tool {
            spec: ToolSpec {
                name: READ_FILE_TOOL_NAME.into(),
                description: if sees_images {
                    READ_FILE_DESCRIPTION_WITH_IMAGES.into()
                } else {
                    READ_FILE_DESCRIPTION.into()
                },
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "path": {
                            "type": "string",
                            "description": "Path relative to the project folder"
                        },
                        "start_line": {
                            "type": "integer",
                            "description": "First line to read, 1-based (as in search_files results)."
                        },
                        "end_line": {
                            "type": "integer",
                            "description": "Last line to read, inclusive."
                        }
                    },
                    "required": ["path"],
                }),
            },
            access: Access::ReadOnly,
            modes: EVERY_MODE,
            run: Run::Seeing(read_file),
        });
    }
    tools
}
