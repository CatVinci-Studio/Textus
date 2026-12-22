//! A single chat completion with no tools, and the models a server
//! lists.

use super::*;

#[derive(Serialize)]
pub(crate) struct ChatMessage {
    pub(crate) role: &'static str,
    pub(crate) content: String,
}

#[derive(Serialize)]
pub(crate) struct ChatRequest {
    pub(crate) model: String,
    pub(crate) messages: Vec<ChatMessage>,
    /// See [`ChatFields::writing_effort`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) reasoning_effort: Option<&'static str>,
    /// See [`ChatFields::writing_thinking_off`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) thinking: Option<Value>,
    /// See [`ChatFields::reasoning_split`].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) reasoning_split: Option<bool>,
}

#[derive(Deserialize, Default)]
pub(crate) struct ChatChoiceMessage {
    #[serde(default)]
    pub(crate) content: Option<String>,
}

#[derive(Deserialize, Default)]
pub(crate) struct ChatChoice {
    #[serde(default)]
    pub(crate) message: ChatChoiceMessage,
}

#[derive(Deserialize, Default)]
pub(crate) struct ChatResponse {
    #[serde(default)]
    pub(crate) choices: Vec<ChatChoice>,
}

pub(crate) fn completion_request(
    model: &str,
    instructions: String,
    user_text: String,
    fields: ChatFields,
) -> ChatRequest {
    ChatRequest {
        model: model.to_string(),
        messages: vec![
            ChatMessage {
                role: "system",
                content: instructions,
            },
            ChatMessage {
                role: "user",
                content: user_text,
            },
        ],
        reasoning_effort: fields.writing_effort,
        thinking: fields
            .writing_thinking_off
            .then(|| json!({"type": "disabled"})),
        reasoning_split: fields.reasoning_split.then_some(true),
    }
}

/// Custom endpoints (self-hosted, local models, third-party OpenAI-compatible
/// servers) most reliably support the older `/chat/completions` shape rather
/// than the newer Responses API, which fewer non-OpenAI servers implement.
/// A call refused as made is sent again without the row's thinking field,
/// as an agent step is ([`crate::capabilities::with_fallback`]).
pub async fn call_completion(
    base_url: &str,
    api_key: Option<&str>,
    model: &str,
    instructions: String,
    user_text: String,
    fields: ChatFields,
) -> Result<String, String> {
    use crate::capabilities::{refused, with_fallback, Feature};
    let fields = match refused(base_url, model, Feature::Thinking) {
        true => fields.without_writing_thinking(),
        false => fields,
    };
    let droppable: &[Feature] = match fields.sets_writing_thinking() {
        true => &[Feature::Thinking],
        false => &[],
    };
    with_fallback(base_url, model, droppable, |dropped| {
        let fields = match dropped.is_empty() {
            true => fields,
            false => fields.without_writing_thinking(),
        };
        let (instructions, user_text) = (instructions.clone(), user_text.clone());
        async move { complete_once(base_url, api_key, model, instructions, user_text, fields).await }
    })
    .await
}

async fn complete_once(
    base_url: &str,
    api_key: Option<&str>,
    model: &str,
    instructions: String,
    user_text: String,
    fields: ChatFields,
) -> Result<String, String> {
    let body = completion_request(model, instructions, user_text, fields);

    let client = crate::http::client();
    let mut req = client.post(chat_completions_url(base_url)).json(&body);
    if let Some(key) = api_key {
        req = with_key(req, base_url, key);
    }

    let res = req.send().await.map_err(crate::http::unsent)?;
    let res = crate::http::succeeded(res, "Custom endpoint request failed").await?;

    let parsed: ChatResponse = res.json().await.map_err(|e| e.to_string())?;
    Ok(parsed
        .choices
        .into_iter()
        .find_map(|c| c.message.content)
        .unwrap_or_default())
}

#[derive(Deserialize)]
pub(crate) struct ModelListEntry {
    pub(crate) id: String,
    /// Unix seconds, when the endpoint says (OpenAI and most compatibles).
    #[serde(default)]
    pub(crate) created: Option<i64>,
}

#[derive(Deserialize, Default)]
pub(crate) struct ModelListResponse {
    #[serde(default)]
    pub(crate) data: Vec<ModelListEntry>,
}

/// Lists models from an OpenAI-compatible `/models` endpoint. Also doubles
/// as the "test connection" check - if this succeeds, the endpoint is
/// reachable and credentials work.
pub async fn list_models(base_url: &str, api_key: Option<&str>) -> Result<Vec<String>, String> {
    let client = crate::http::client();
    let mut req = client.get(models_url(base_url));
    if let Some(key) = api_key {
        req = with_key(req, base_url, key);
    }

    let res = req.send().await.map_err(crate::http::unsent)?;
    let res = crate::http::succeeded(res, "Could not list models").await?;

    let parsed: ModelListResponse = res.json().await.map_err(|e| e.to_string())?;
    Ok(crate::models::tidy(
        parsed
            .data
            .into_iter()
            .map(|m| (m.id, m.created.map(|c| format!("{c:020}"))))
            .collect(),
    ))
}
