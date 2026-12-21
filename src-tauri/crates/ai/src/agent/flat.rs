use aicompat::agent::{AgentTurn, StepResult};
use aicompat::providers::AgentProvider;

/// Models without tool calling get the conversation flattened into one
/// plain-text turn and a single step without tools, at the thinking the
/// request asked for. Streamed, as every agent step is: a model may think
/// for minutes before it answers, and a stream is cut only by silence, where
/// a whole-body request is cut at its total time (#952).
pub async fn flattened_chat_turn(
    agent: &AgentProvider,
    instructions: &str,
    history: Vec<AgentTurn>,
    message: String,
) -> Result<Vec<AgentTurn>, String> {
    fn turn_to_plain_text(turn: &AgentTurn) -> Option<String> {
        match turn {
            // Images are dropped on purpose: the command already refused an
            // image-carrying message for these providers.
            AgentTurn::User { text, .. } => Some(format!("User: {text}")),
            AgentTurn::Assistant { text, .. } => Some(format!("Assistant: {text}")),
            _ => None,
        }
    }

    let user_turn = AgentTurn::user(message);
    let mut transcript: Vec<String> = history.iter().filter_map(turn_to_plain_text).collect();
    if let Some(t) = turn_to_plain_text(&user_turn) {
        transcript.push(t);
    }

    let asked = [AgentTurn::user(transcript.join("\n\n"))];
    let (step, _) = agent.step(instructions, &asked, &[], &|_| {}).await?;
    match step {
        StepResult::Done(text) => Ok(vec![user_turn, AgentTurn::assistant(text)]),
        StepResult::ToolCalls(_) => Err("The model asked for a tool it wasn't given.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use aicompat::capabilities::{ChatFields, ThinkingLevel};
    use aicompat::providers::Endpoint;
    use std::io::{Read, Write};

    /// A local Chat Completions server that answers one request, as Ollama
    /// streams a model that thinks: its thoughts as `reasoning`, then the
    /// answer. A request that isn't streamed gets an answer it must not be
    /// read as. Returns the address and the request's body.
    fn thinking_server() -> (String, std::sync::mpsc::Receiver<serde_json::Value>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}/v1", listener.local_addr().unwrap());
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            let mut raw = Vec::new();
            let mut buf = [0u8; 65536];
            let body = loop {
                let n = socket.read(&mut buf).unwrap();
                raw.extend_from_slice(&buf[..n]);
                let Some(at) = raw.windows(4).position(|w| w == b"\r\n\r\n") else {
                    continue;
                };
                let head = String::from_utf8_lossy(&raw[..at]).to_lowercase();
                let length: usize = head
                    .lines()
                    .find_map(|l| l.strip_prefix("content-length:"))
                    .map_or(0, |v| v.trim().parse().unwrap());
                if raw.len() >= at + 4 + length {
                    break serde_json::from_slice::<serde_json::Value>(&raw[at + 4..]).unwrap();
                }
            };
            let reply = if body["stream"] == true {
                let mut events = String::new();
                for thought in ["Let me ", "think."] {
                    let delta = serde_json::json!({"choices": [{"delta": {"reasoning": thought}}]});
                    events.push_str(&format!("data: {delta}\n\n"));
                }
                let answer = serde_json::json!({
                    "choices": [{"delta": {"content": "I am a model."}, "finish_reason": "stop"}]
                });
                events.push_str(&format!("data: {answer}\n\ndata: [DONE]\n\n"));
                format!("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n{events}")
            } else {
                let whole = r#"{"choices":[{"message":{"content":"unstreamed"}}]}"#;
                format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{whole}",
                    whole.len()
                )
            };
            socket.write_all(reply.as_bytes()).unwrap();
            let _ = tx.send(body);
        });
        (base, rx)
    }

    fn ollama(base_url: String, thinking: ThinkingLevel) -> AgentProvider {
        AgentProvider {
            id: "ollama".into(),
            model: "deepseek-r1:7b".into(),
            endpoint: Endpoint::ChatCompletions {
                base_url,
                api_key: None,
                fields: ChatFields::NONE,
                stream_usage: false,
            },
            thinking,
            native_search: None,
            enforce_binding: false,
        }
    }

    /// A model without tools (deepseek-r1 on Ollama) is answered streamed, so
    /// minutes of thinking don't run into a whole-body request's total time,
    /// at the thinking the request asked for; its thoughts stay out of the
    /// reply (#952).
    #[test]
    fn a_model_without_tools_is_answered_streamed_at_the_asked_thinking() {
        for (level, effort) in [(ThinkingLevel::Auto, "none"), (ThinkingLevel::Deep, "high")] {
            let (base, seen) = thinking_server();
            let agent = ollama(base, level);
            let turns = tokio::runtime::Runtime::new()
                .unwrap()
                .block_on(flattened_chat_turn(
                    &agent,
                    "rules",
                    vec![],
                    "introduce yourself.".into(),
                ))
                .unwrap();
            let body = seen.recv().unwrap();
            assert_eq!(body["stream"], true);
            assert_eq!(body["reasoning_effort"], effort, "{level:?}");
            assert!(body.get("tools").is_none());
            match &turns[..] {
                [AgentTurn::User { text, .. }, AgentTurn::Assistant { text: answer, .. }] => {
                    assert_eq!(text, "introduce yourself.");
                    assert_eq!(answer, "I am a model.");
                }
                other => panic!("{} turns", other.len()),
            }
        }
    }
}
