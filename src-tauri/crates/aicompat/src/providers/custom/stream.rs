//! A streamed reply put together chunk by chunk: its text, reasoning and
//! tool calls, each call kept apart by its own id.

use super::*;

/// The ids a step's tool calls go by. Some servers number calls from `call_0`
/// in every reply or send no id at all, and the app keys a proposal by its
/// call's id, so a call keeps its id unless it is taken or missing.
#[derive(Default)]
pub(crate) struct CallIds {
    pub(crate) taken: std::collections::HashSet<String>,
}

impl CallIds {
    pub(crate) fn from_history(history: &[AgentTurn]) -> Self {
        let taken = history
            .iter()
            .filter_map(|turn| match turn {
                AgentTurn::ToolCall { call_id, .. } => Some(call_id.clone()),
                _ => None,
            })
            .collect();
        CallIds { taken }
    }

    /// The id the call at `index` goes by: `sent`, or one made from it.
    pub(crate) fn claim(&mut self, sent: &str, index: usize) -> String {
        let base = if sent.is_empty() {
            format!("call_{index}")
        } else {
            sent.to_string()
        };
        let mut id = base.clone();
        let mut n = 2;
        while self.taken.contains(&id) {
            id = format!("{base}~{n}");
            n += 1;
        }
        self.taken.insert(id.clone());
        id
    }
}

/// One tool call under construction while a Chat Completions stream is read: id
/// and name come first, the JSON arguments in pieces after, all addressed by
/// array index rather than id.
#[derive(Default)]
pub(crate) struct StreamToolCall {
    /// The id the server sent, then (once started) the one it goes by.
    pub(crate) id: String,
    pub(crate) name: String,
    pub(crate) args: String,
    /// ToolStart is reported once, when both id and name have arrived.
    pub(crate) started: bool,
    /// What the server sent beside the call for it to have back
    /// (`extra_content`: Gemini's thought signature).
    pub(crate) extra: Option<Value>,
}

/// Rebuilds the non-streaming `choices[0].message` result from Chat Completions
/// SSE chunks, reporting fragments through `on_event`.
#[derive(Default)]
pub(crate) struct ChatStreamAccumulator {
    pub(crate) text: String,
    pub(crate) reasoning: String,
    pub(crate) calls: Vec<StreamToolCall>,
    pub(crate) error: Option<String>,
    pub(crate) search: SearchReport,
    /// From the chunk that carries it - the last, with `include_usage`.
    pub(crate) usage: Option<StepUsage>,
    pub(crate) ids: CallIds,
    /// Why the reply ended, from its last chunk: "length" when the output
    /// limit cut it.
    pub(crate) finish_reason: Option<String>,
}

impl ChatStreamAccumulator {
    pub(crate) fn apply(&mut self, data: &str, on_event: EventSink<'_>) {
        if self.error.is_some() || data.trim() == "[DONE]" {
            return;
        }
        let Ok(chunk) = serde_json::from_str::<Value>(data) else {
            return;
        };
        // Mid-stream failures arrive as an `error` object in the data
        // payload (the HTTP status was already 200 by the time they occur).
        if let Some(error) = chunk.get("error") {
            let kind = crate::error_kind::from_error_object(error);
            self.error = Some(crate::error_kind::tagged(
                format!("Custom endpoint request failed: {error}"),
                kind,
            ));
            return;
        }
        if let Some(usage) = chunk.get("usage").and_then(StepUsage::from_openai) {
            self.usage = Some(usage);
        }
        let choice = chunk
            .get("choices")
            .and_then(|c| c.as_array())
            .and_then(|c| c.first());
        if let Some(reason) = choice
            .and_then(|c| c.get("finish_reason"))
            .and_then(|r| r.as_str())
        {
            self.finish_reason = Some(reason.to_string());
        }
        let Some(delta) = choice.and_then(|c| c.get("delta")) else {
            self.search.take(&Value::Null, &chunk);
            return;
        };
        self.search.take(delta, &chunk);

        if let Some(thought) = reasoning_of(delta) {
            if !thought.is_empty() {
                self.reasoning.push_str(thought);
                on_event(ProviderEvent::Thinking(thought));
            }
        }

        if let Some(text) = delta.get("content").and_then(|c| c.as_str()) {
            // Gemini's thoughts come as text, marked.
            if gemini_thoughts::is_thought(delta) {
                self.add(text, "", on_event);
            } else {
                self.add("", text, on_event);
            }
        }

        for tc in delta
            .get("tool_calls")
            .and_then(|v| v.as_array())
            .into_iter()
            .flatten()
        {
            let index = tc
                .get("index")
                .and_then(|i| i.as_u64())
                .map(|i| i as usize)
                .unwrap_or(self.calls.len().saturating_sub(1));
            while self.calls.len() <= index {
                self.calls.push(StreamToolCall::default());
            }
            let call = &mut self.calls[index];
            if let Some(extra) = tc.get("extra_content") {
                call.extra = Some(extra.clone());
            }
            if let Some(id) = tc.get("id").and_then(|v| v.as_str()) {
                if !call.started {
                    call.id = id.to_string();
                }
            }
            if let Some(name) = tc
                .get("function")
                .and_then(|f| f.get("name"))
                .and_then(|v| v.as_str())
            {
                call.name = name.to_string();
            }
            if !call.started && !call.name.is_empty() {
                call.started = true;
                call.id = self.ids.claim(&call.id, index);
                on_event(ProviderEvent::ToolStart {
                    call_id: &call.id,
                    name: &call.name,
                });
            }
            if let Some(part) = tc
                .get("function")
                .and_then(|f| f.get("arguments"))
                .and_then(|v| v.as_str())
            {
                if !part.is_empty() {
                    call.args.push_str(part);
                    if call.started {
                        on_event(ProviderEvent::ToolArgs {
                            call_id: &call.id,
                            delta: part,
                        });
                    }
                }
            }
        }
    }

    fn add(&mut self, thought: &str, text: &str, on_event: EventSink<'_>) {
        if !thought.is_empty() {
            self.reasoning.push_str(thought);
            on_event(ProviderEvent::Thinking(thought));
        }
        if !text.is_empty() {
            self.text.push_str(text);
            on_event(ProviderEvent::Text(text));
        }
    }

    pub(crate) fn into_step_result(self, on_event: EventSink<'_>) -> StepResult {
        let mut calls: Vec<AgentTurn> = self
            .calls
            .into_iter()
            .filter(|c| c.started)
            .map(|c| AgentTurn::ToolCall {
                call_id: c.id,
                name: c.name,
                arguments: if c.args.is_empty() {
                    "{}".to_string()
                } else {
                    c.args
                },
                reasoning: c.extra.map(call_extra),
            })
            .collect();
        if !calls.is_empty() {
            attach_reasoning(&mut calls, &self.reasoning);
            StepResult::calls_with_text(calls, self.search.cite(&self.text, on_event))
        } else {
            StepResult::Done(self.search.cite(&self.text, on_event))
        }
    }
}

impl ChatStreamAccumulator {
    /// Why the reply can't be used, if it was cut inside a tool call - by the
    /// output limit, or by the connection ending first: its half-JSON
    /// arguments would reach the tool as `{}` and send the model round in
    /// circles.
    pub(crate) fn cut_off(&self) -> Option<String> {
        let last = self.calls.last()?;
        if self.finish_reason.as_deref() == Some("length") {
            return Some(
                "The model hit its output limit in the middle of an edit. \
                 Try asking for a smaller change at a time."
                    .into(),
            );
        }
        let whole =
            last.args.trim().is_empty() || serde_json::from_str::<Value>(&last.args).is_ok();
        (self.finish_reason.is_none() && !whole)
            .then(|| "The connection ended in the middle of the reply. Try again.".into())
    }
}
