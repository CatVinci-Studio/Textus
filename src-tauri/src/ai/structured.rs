//! One way to ask a model for an answer of a set shape: the shape goes as a
//! tool's parameters and the answer comes back as that call's arguments, the
//! channel every tool-calling dialect has for structured data (and checks
//! against the schema, where the server checks). A model that takes no
//! tools, or answers in text all the same, is read by the one fallback
//! here: the JSON value its reply is.

use crate::ai::agent::{Model, Watch};
use aicompat::agent::{AgentTurn, StepResult, ToolSpec};
use aicompat::capabilities::{self, Feature, ThinkingLevel};
use serde_json::Value;
use tauri::AppHandle;

/// An answer's shape: the tool it is given through.
pub(crate) struct Shape {
    pub name: &'static str,
    pub description: &'static str,
    /// The JSON schema of the answer, an object.
    pub schema: Value,
}

impl Shape {
    fn spec(&self) -> ToolSpec {
        ToolSpec {
            name: self.name.into(),
            description: self.description.into(),
            parameters: self.schema.clone(),
        }
    }

    /// The request's instructions, told how to answer: by the call. Its
    /// own instructions describe the JSON, which is the call's arguments.
    fn told(&self, instructions: &str) -> String {
        format!(
            "{instructions}\n\nGive your answer by calling `{}` once, its arguments the JSON object described above.",
            self.name
        )
    }

    /// The answer in a step: the arguments of its call to this shape's
    /// tool, else the JSON its text is. Null when neither reads.
    pub(crate) fn read(&self, step: StepResult) -> Value {
        match step {
            StepResult::ToolCalls(calls) => calls
                .iter()
                .find_map(|call| match call {
                    AgentTurn::ToolCall {
                        name, arguments, ..
                    } if name == self.name => serde_json::from_str(arguments).ok(),
                    _ => None,
                })
                .unwrap_or(Value::Null),
            StepResult::Done(text) => from_text(&text),
        }
    }
}

/// The fallback for a reply in text: the JSON object or array it is -
/// whole, or between its first opening bracket and its last closing one,
/// which takes off a code fence or a sentence around it. Null when there is
/// none.
pub(crate) fn from_text(text: &str) -> Value {
    if let Ok(value) = serde_json::from_str::<Value>(text.trim()) {
        if value.is_object() || value.is_array() {
            return value;
        }
    }
    // The outermost first: an object holding an array opens before it.
    let mut pairs: Vec<(usize, char)> = [('{', '}'), ('[', ']')]
        .iter()
        .filter_map(|&(open, close)| Some((text.find(open)?, close)))
        .collect();
    pairs.sort_unstable();
    pairs
        .into_iter()
        .find_map(|(start, close)| {
            let end = text.rfind(close)?;
            serde_json::from_str::<Value>(text.get(start..=end)?).ok()
        })
        .unwrap_or(Value::Null)
}

/// One step of `model` answering `message` in `shape`.
pub(crate) async fn ask(
    model: &dyn Model,
    instructions: &str,
    message: String,
    shape: &Shape,
    watch: Watch<'_>,
) -> Result<Value, String> {
    let turns = [AgentTurn::user(message)];
    let step = model
        .step_watched(&shape.told(instructions), &turns, &[shape.spec()], watch)
        .await?;
    Ok(shape.read(step))
}

/// [`ask`] on a provider and model of the app's settings (`model` None: the
/// provider's writing default), thinking as little as the model allows: by
/// its tool call where it takes tools, else in plain text. A model whose
/// tool support isn't known and refuses the call as made is asked in plain
/// text, and that is remembered.
pub(crate) async fn ask_provider(
    app: &AppHandle,
    provider: &str,
    model: Option<&str>,
    instructions: &str,
    message: String,
    shape: &Shape,
) -> Result<Value, String> {
    let entry = crate::ai::catalog::find(provider)
        .ok_or_else(|| format!("unknown provider: {provider}"))?;
    let model = model
        .filter(|m| !m.is_empty())
        .or(entry.default_model)
        .map(str::to_string);
    let agent = crate::ai::route::agent_provider(
        app,
        provider,
        entry,
        model.clone(),
        ThinkingLevel::Fast,
        None,
    )
    .await?;
    let in_text = || async {
        crate::ai::client::call(
            app,
            provider,
            instructions.to_string(),
            message.clone(),
            model.as_deref(),
        )
        .await
        .map(|text| from_text(&text))
    };
    match agent {
        Some(agent) if agent.takes_tools() != Some(false) => {
            match ask(&agent, instructions, message.clone(), shape, &|_| {}).await {
                Err(e) if agent.takes_tools().is_none() && capabilities::refused_as_made(&e) => {
                    let answer = in_text().await;
                    if answer.is_ok() {
                        capabilities::remember_refusal(
                            agent.server(),
                            &agent.model,
                            Feature::Tools,
                        );
                    }
                    answer
                }
                answer => answer,
            }
        }
        _ => in_text().await,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn call(name: &str, arguments: &str) -> AgentTurn {
        AgentTurn::ToolCall {
            call_id: "c1".into(),
            name: name.into(),
            arguments: arguments.into(),
            reasoning: None,
        }
    }

    fn shape() -> Shape {
        Shape {
            name: "answer",
            description: "The answer.",
            schema: json!({"type": "object"}),
        }
    }

    #[test]
    fn the_answer_is_the_calls_arguments() {
        let step = StepResult::ToolCalls(vec![
            call("other", "{\"x\": 1}"),
            call("answer", "{\"genre\": \"report\"}"),
        ]);
        assert_eq!(shape().read(step), json!({"genre": "report"}));
        let broken = StepResult::ToolCalls(vec![call("answer", "{\"genre\": ")]);
        assert_eq!(shape().read(broken), Value::Null);
    }

    #[test]
    fn a_reply_in_text_is_read_as_the_json_it_is_however_it_is_wrapped() {
        let fenced = "Here it is:\n```json\n{\"a\": [1, 2]}\n```\nDone.";
        assert_eq!(
            shape().read(StepResult::Done(fenced.into())),
            json!({"a": [1, 2]})
        );
        assert_eq!(
            from_text("Questions: [\"one\", \"two\"]."),
            json!(["one", "two"])
        );
        assert_eq!(from_text("{\"q\": [\"one\"]}"), json!({"q": ["one"]}));
    }

    #[test]
    fn a_reply_without_json_reads_as_nothing() {
        for text in ["I can't tell.", "} then {", "{not json}", "42", "\"text\""] {
            assert_eq!(from_text(text), Value::Null, "{text}");
        }
    }

    #[test]
    fn the_model_is_told_to_answer_by_the_call() {
        assert!(shape()
            .told("Answer as JSON.")
            .ends_with("by calling `answer` once, its arguments the JSON object described above."));
    }
}
