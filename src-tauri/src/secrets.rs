use keyring::Entry;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const SERVICE_NAME: &str = "com.poe2gearmaster.app";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatGPTOAuthTokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at: u64,
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretStatus {
    pub has_openai_key: bool,
    pub has_gemini_key: bool,
    pub has_anthropic_key: bool,
    pub has_chatgpt_oauth: bool,
    pub chatgpt_account_email: Option<String>,
    pub chatgpt_expires_at: Option<u64>,
}

fn entry(key: &str) -> Result<Entry, String> {
    Entry::new(SERVICE_NAME, key).map_err(|e| format!("Keyring init error: {e}"))
}

pub fn set_secret(key: &str, value: &str) -> Result<(), String> {
    let e = entry(key)?;
    if value.trim().is_empty() {
        let _ = e.delete_credential();
        return Ok(());
    }
    e.set_password(value.trim())
        .map_err(|err| format!("Failed saving secret '{key}': {err}"))
}

pub fn get_secret(key: &str) -> Option<String> {
    entry(key).ok()?.get_password().ok().filter(|s| !s.is_empty())
}

pub fn delete_secret(key: &str) -> Result<(), String> {
    let e = entry(key)?;
    let _ = e.delete_credential();
    Ok(())
}

/// Persistent `ext_agent_host_id` required by OpenAI's local desktop "Sign in with ChatGPT" flow.
pub fn get_or_create_host_id() -> String {
    if let Some(existing) = get_secret("chatgpt_host_id") {
        return existing;
    }
    let host_id = format!("urn:uuid:{}", Uuid::new_v4());
    let _ = set_secret("chatgpt_host_id", &host_id);
    host_id
}

pub fn save_chatgpt_tokens(tokens: &ChatGPTOAuthTokens) -> Result<(), String> {
    let json = serde_json::to_string(tokens).map_err(|e| e.to_string())?;
    set_secret("chatgpt_oauth_tokens", &json)
}

pub fn load_chatgpt_tokens() -> Option<ChatGPTOAuthTokens> {
    let raw = get_secret("chatgpt_oauth_tokens")?;
    serde_json::from_str(&raw).ok()
}

pub fn clear_chatgpt_tokens() -> Result<(), String> {
    delete_secret("chatgpt_oauth_tokens")
}

pub fn get_secret_status() -> SecretStatus {
    let oauth = load_chatgpt_tokens();
    SecretStatus {
        has_openai_key: get_secret("openai_api_key").is_some(),
        has_gemini_key: get_secret("gemini_api_key").is_some(),
        has_anthropic_key: get_secret("anthropic_api_key").is_some(),
        has_chatgpt_oauth: oauth.is_some(),
        chatgpt_account_email: oauth.as_ref().and_then(|t| t.email.clone()),
        chatgpt_expires_at: oauth.as_ref().map(|t| t.expires_at),
    }
}
