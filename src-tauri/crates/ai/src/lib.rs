pub mod agent;
pub mod app_identity;
pub mod attachment;
pub mod auth;
pub mod builtin;
pub mod cancel;
pub mod catalog;
pub mod client;
pub mod conventions;
pub mod doc_blocks;
pub mod doc_data;
pub mod doc_title;
pub mod file_changes;
pub mod host;
pub mod images;
pub mod json_stream;
pub mod kept_proposals;
#[cfg(desktop)]
pub mod mcp;
pub mod memory;
pub mod net;
pub mod next_message;
pub mod own_notes;
pub mod paper;
pub mod problem_report;
pub mod project;
pub mod project_data;
pub mod records;
pub mod route;
pub mod rules;
pub mod scratch;
pub mod side_budget;
pub mod sink;
pub mod steer;
pub mod structured;
pub mod tools;
pub mod ui_language;
pub mod web;
pub mod web_asset;
pub mod workspace;

/// The settings.json field of the Enable Textus AI master switch. Missing
/// means on.
pub const TEXTUS_AI_SETTING: &str = "textusAi";

/// What a request to an AI service is refused with while Textus AI is off.
pub const TEXTUS_AI_OFF: &str = "textus-ai-off";

/// Refuses a command that would send something to an AI service while Textus
/// AI is off. The frontend checks too; this is the backstop.
pub fn ensure_on() -> Result<(), String> {
    if ::files::settings::read_flag(TEXTUS_AI_SETTING) {
        Ok(())
    } else {
        Err(TEXTUS_AI_OFF.to_string())
    }
}

/// `text` trimmed and cut to at most `most` characters, an ellipsis where
/// it was cut: what the model or a card is shown of something long.
pub fn clip(text: &str, most: usize) -> String {
    let text = text.trim();
    match text.char_indices().nth(most) {
        Some((at, _)) => format!("{}…", text[..at].trim_end()),
        None => text.to_string(),
    }
}

/// What an outside tool (MCP, a plugin's) answered, as the model is shown
/// it: a word for nothing, and at most `most` characters, said where cut.
pub fn outside_tool_result(text: String, most: usize) -> String {
    if text.trim().is_empty() {
        return "(The tool returned nothing.)".to_string();
    }
    match text.char_indices().nth(most) {
        Some((at, _)) => format!("{}\n[cut off: the rest was too long]", &text[..at]),
        None => text,
    }
}

#[cfg(test)]
mod tests {
    use super::TEXTUS_AI_SETTING;
    use serde_json::json;

    #[test]
    fn textus_ai_is_off_only_when_switched_off() {
        use ::files::settings::flag;
        assert!(!flag(Some(json!(false)), TEXTUS_AI_SETTING));
        assert!(flag(Some(json!(true)), TEXTUS_AI_SETTING));
        // Saved by a build from before the switch: on.
        assert!(flag(None, TEXTUS_AI_SETTING));
    }
}
