//! Help > Report a Problem's report, sent through the app's proxy.

use serde::{Deserialize, Serialize};
use std::time::Duration;

/// The Worker that files a report as a GitHub issue (services/feedback).
const FEEDBACK_URL: &str = "https://textus.md/api/feedback";

/// A report as services/feedback/issue.ts reads it.
#[derive(Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct ProblemReport {
    pub kind: String,
    pub area: String,
    pub severity: Option<String>,
    pub description: String,
    pub details: String,
    pub contact: Option<String>,
    pub version: String,
    pub language: String,
}

/// The issue a report became.
#[derive(Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct SentReport {
    pub url: String,
    pub number: u32,
}

/// Files `report`. sendLimit when this computer has sent its share today;
/// otherwise the connection's or the service's error.
pub async fn send(report: ProblemReport) -> Result<SentReport, String> {
    let client = crate::net::public_client(Duration::from_secs(10), Duration::from_secs(30))?
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .post(FEEDBACK_URL)
        .json(&report)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    match response.status().as_u16() {
        201 => response.json().await.map_err(|e| e.to_string()),
        429 => Err(::files::errors::error("sendLimit")),
        status => Err(format!("The feedback service answered {status}.")),
    }
}
