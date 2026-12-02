//! A step's result made ready for the loop: what block ids name filled in, the
//! document's conventions applied to proposed text, pictures placed.

use super::*;

/// Makes each propose_edit's new text in a step follow the conventions the
/// document already follows, before the call reaches the tool, history and
/// frontend, so the user sees the fixed text. Returns the rules applied.
pub(crate) fn postfix_step(
    result: StepResult,
    document: &Document,
    conventions: &Conventions,
) -> (StepResult, Vec<&'static str>) {
    let StepResult::ToolCalls(calls) = result else {
        return (result, Vec::new());
    };
    let mut applied = Vec::new();
    // An edit naming its block gets what the block says filled in, its ids kept
    // for the frontend to place it by.
    let calls = calls
        .into_iter()
        .map(|call| match call {
            AgentTurn::ToolCall {
                call_id,
                name,
                arguments,
                reasoning,
            } if name == tools::PROPOSE_EDIT_TOOL_NAME => {
                // The conventions go over each new sentence the edit makes,
                // before it is composed, so its hunks and its text agree.
                let arguments =
                    doc_blocks::resolve_edit_arguments(document, &arguments, &mut |text| {
                        let (fixed, rules) =
                            crate::ai::rules::postfix::proposal_text(document, text, conventions);
                        applied.extend(rules);
                        fixed
                    });
                AgentTurn::ToolCall {
                    call_id,
                    name,
                    arguments,
                    reasoning,
                }
            }
            // A comment or a picture names its block too.
            AgentTurn::ToolCall {
                call_id,
                name,
                arguments,
                reasoning,
            } if name == tools::ADD_COMMENT_TOOL_NAME
                || name == crate::ai::images::GENERATE_IMAGE_TOOL_NAME =>
            {
                AgentTurn::ToolCall {
                    arguments: doc_blocks::resolve_target_arguments(document, &arguments),
                    call_id,
                    name,
                    reasoning,
                }
            }
            other => other,
        })
        .collect();
    applied.dedup();
    (StepResult::ToolCalls(calls), applied)
}

/// A step's result as the loop takes it: [`postfix_step`] applied and inline
/// pictures placed. Returns the rules applied, for the eval to record.
pub(crate) fn settle_step(
    result: StepResult,
    document: &Document,
    conventions: &Conventions,
    pictures: Option<&InlinePictures<'_>>,
) -> (StepResult, Vec<&'static str>) {
    let result = super::lists::split_calls(result);
    let (result, applied) = postfix_step(edits_before_comments(result), document, conventions);
    let result = match pictures {
        Some(pictures) => pictures.place(result),
        None => result,
    };
    (result, applied)
}

/// A step's edits run before its comments, so a comment knows whether the
/// request has proposed a change. Everything else keeps its place.
fn edits_before_comments(result: StepResult) -> StepResult {
    let StepResult::ToolCalls(mut calls) = result else {
        return result;
    };
    let named =
        |t: &AgentTurn, tool: &str| matches!(t, AgentTurn::ToolCall { name, .. } if name == tool);
    let Some(last_edit) = calls
        .iter()
        .rposition(|t| named(t, tools::PROPOSE_EDIT_TOOL_NAME))
    else {
        return StepResult::ToolCalls(calls);
    };
    let early: Vec<usize> = (0..last_edit)
        .filter(|&i| named(&calls[i], tools::ADD_COMMENT_TOOL_NAME))
        .collect();
    let moved: Vec<AgentTurn> = early.iter().rev().map(|&i| calls.remove(i)).rev().collect();
    let at = last_edit + 1 - moved.len();
    calls.splice(at..at, moved);
    StepResult::ToolCalls(calls)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::doc_blocks::edit::HUNKS_KEY;
    use serde_json::{json, Value};

    /// The conventions go over the sentences an edit changes, and its text is
    /// its hunks joined: what the card shows is what Accept writes.
    #[test]
    fn conventions_fix_the_changed_sentences_and_text_is_the_hunks_joined() {
        let document = Document::from_markdown(
            "# 周报\n\n本周我们完成了三项工作，进展顺利。下周继续推进，争取月底上线。团队讨论了预算问题，没有分歧。",
        );
        let p = document.blocks[1].id.clone();
        let call = AgentTurn::ToolCall {
            call_id: "c".into(),
            name: tools::PROPOSE_EDIT_TOOL_NAME.into(),
            arguments: json!({"action": "replace", "block": p, "sentences": [
                {"id": format!("{p}.3"), "text": "团队讨论了预算,没有分歧..."}
            ]})
            .to_string(),
            reasoning: None,
        };
        let (result, rules) = postfix_step(
            StepResult::ToolCalls(vec![call]),
            &document,
            &Conventions::default(),
        );
        let StepResult::ToolCalls(calls) = result else {
            panic!()
        };
        let AgentTurn::ToolCall { arguments, .. } = &calls[0] else {
            panic!()
        };
        let v: Value = serde_json::from_str(arguments).unwrap();
        let joined: String = v[HUNKS_KEY]
            .as_array()
            .unwrap()
            .iter()
            .map(|h| {
                h.get("text")
                    .or_else(|| h.get("after"))
                    .unwrap()
                    .as_str()
                    .unwrap()
            })
            .collect();
        assert_eq!(v["text"], joined.trim_end());
        assert_eq!(
            v["text"],
            "本周我们完成了三项工作，进展顺利。下周继续推进，争取月底上线。团队讨论了预算，没有分歧……"
        );
        assert!(rules.contains(&"zh.punct.halfwidth"));
    }
}
