use crate::oauth::get_valid_chatgpt_access_token;
use crate::secrets::get_secret;
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AIProviderConfig {
    pub provider: String,
    pub openai_model: String,
    pub chatgpt_client_id: String,
    pub chatgpt_model: String,
    pub gemini_model: String,
    pub anthropic_model: String,
    pub local_base_url: String,
    pub local_model: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoachRequestPayload {
    pub candidate_raw: String,
    pub equipped_raw: Option<String>,
    pub profile_summary: String,
    pub evaluation_summary: String,
    pub comparison_summary: Option<String>,
    pub character_level: u32,
    pub zone_context: Option<String>,
    pub user_question: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoachResponse {
    pub ok: bool,
    pub provider_used: String,
    pub model_used: Option<String>,
    pub answer: Option<String>,
    pub error: Option<String>,
}

const SYSTEM_PROMPT: &str = "\
You are a concise, experienced Path of Exile 2 leveling coach helping a player decide whether an item is actually good or an upgrade.
Rules:
- Keep answers scannable in 3 to 5 crisp bullet points (under 140 words total) so the player can glance at it over the game.
- Start with a bold 1-line verdict: **EQUIP**, **CRAFT & KEEP**, **SITUATIONAL**, or **SKIP / VENDOR**.
- Explain the 'why' in plain English (e.g., why +2 to Spell Skills or empty rune sockets beat a flashy Rare, or why losing Movement Speed / Resists hurts).
- Give 1 concrete PoE 2 crafting tip if relevant (Iron/Res Runes, Regal Orb, Exalt, Essence, or don't waste currency).
- Never invent stats not present in the item text.";

fn build_user_prompt(req: &CoachRequestPayload) -> String {
    let mut prompt = format!(
        "Character Level: {}\nActive Build Profile: {}\nLocal Engine Summary: {}\n",
        req.character_level, req.profile_summary, req.evaluation_summary
    );

    if let Some(zone) = &req.zone_context {
        if !zone.trim().is_empty() {
            prompt.push_str(&format!("Current Location: {zone}\n"));
        }
    }
    if let Some(cmp) = &req.comparison_summary {
        prompt.push_str(&format!("Comparison Summary: {cmp}\n"));
    }
    if let Some(eq) = &req.equipped_raw {
        prompt.push_str(&format!("\n--- CURRENTLY EQUIPPED (ITEM A) ---\n{eq}\n"));
    }
    prompt.push_str(&format!("\n--- CANDIDATE ITEM (ITEM B) ---\n{}\n", req.candidate_raw));

    if let Some(q) = &req.user_question {
        if !q.trim().is_empty() {
            prompt.push_str(&format!("\nPlayer's specific question: {}\n", q.trim()));
        }
    }
    prompt
}

async fn call_openai_compatible(
    base_url: &str,
    bearer_token: Option<&str>,
    model: &str,
    user_prompt: &str,
) -> Result<String, String> {
    let url = format!("{}/chat/completions", base_url.trim_end_matches('/'));
    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(45))
        .build()
        .map_err(|e| e.to_string())?;

    let mut req = http.post(&url).json(&json!({
        "model": model,
        "temperature": 0.3,
        "max_tokens": 360,
        "messages": [
            { "role": "system", "content": SYSTEM_PROMPT },
            { "role": "user", "content": user_prompt }
        ]
    }));

    if let Some(token) = bearer_token {
        req = req.bearer_auth(token);
    }

    let res = req
        .send()
        .await
        .map_err(|e| format!("Network error contacting {url}: {e}"))?;

    if !res.status().is_success() {
        let status = res.status();
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Provider HTTP {status}: {body}"));
    }

    let json_val: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    json_val
        .pointer("/choices/0/message/content")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .ok_or_else(|| "Unexpected response format from OpenAI-compatible endpoint.".to_string())
}

async fn call_gemini(api_key: &str, model: &str, user_prompt: &str) -> Result<String, String> {
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent?key={}",
        model.trim(),
        api_key.trim()
    );
    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(45))
        .build()
        .map_err(|e| e.to_string())?;

    let res = http
        .post(&url)
        .json(&json!({
            "systemInstruction": {
                "parts": [{ "text": SYSTEM_PROMPT }]
            },
            "contents": [{
                "role": "user",
                "parts": [{ "text": user_prompt }]
            }],
            "generationConfig": {
                "temperature": 0.3,
                "maxOutputTokens": 420
            }
        }))
        .send()
        .await
        .map_err(|e| format!("Gemini network error: {e}"))?;

    if !res.status().is_success() {
        let status = res.status();
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Gemini HTTP {status}: {body}"));
    }

    let val: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    val.pointer("/candidates/0/content/parts/0/text")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .ok_or_else(|| "Unexpected response format from Gemini API.".to_string())
}

async fn call_anthropic(api_key: &str, model: &str, user_prompt: &str) -> Result<String, String> {
    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(45))
        .build()
        .map_err(|e| e.to_string())?;

    let res = http
        .post("https://api.anthropic.com/v1/messages")
        .header("x-api-key", api_key.trim())
        .header("anthropic-version", "2023-06-01")
        .json(&json!({
            "model": model.trim(),
            "max_tokens": 420,
            "temperature": 0.3,
            "system": SYSTEM_PROMPT,
            "messages": [{ "role": "user", "content": user_prompt }]
        }))
        .send()
        .await
        .map_err(|e| format!("Anthropic network error: {e}"))?;

    if !res.status().is_success() {
        let status = res.status();
        let body = res.text().await.unwrap_or_default();
        return Err(format!("Anthropic HTTP {status}: {body}"));
    }

    let val: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    val.pointer("/content/0/text")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .ok_or_else(|| "Unexpected response format from Anthropic API.".to_string())
}

pub async fn run_ai_coach(
    config: AIProviderConfig,
    payload: CoachRequestPayload,
) -> CoachResponse {
    let user_prompt = build_user_prompt(&payload);

    match config.provider.as_str() {
        "offline" => CoachResponse {
            ok: false,
            provider_used: "offline".to_string(),
            model_used: None,
            answer: None,
            error: Some(
                "AI Coach is currently set to Offline Only. Choose Local LLM (Ollama/LM Studio), Sign in with ChatGPT, or a Cloud API key in Settings."
                    .to_string(),
            ),
        },
        "chatgpt_oauth" => match get_valid_chatgpt_access_token(&config.chatgpt_client_id).await {
            Ok(token) => {
                let model = if config.chatgpt_model.trim().is_empty() {
                    "gpt-4.1-mini"
                } else {
                    config.chatgpt_model.trim()
                };
                match call_openai_compatible(
                    "https://api.openai.com/v1",
                    Some(&token),
                    model,
                    &user_prompt,
                )
                .await
                {
                    Ok(answer) => CoachResponse {
                        ok: true,
                        provider_used: "ChatGPT Subscription (OAuth)".to_string(),
                        model_used: Some(model.to_string()),
                        answer: Some(answer),
                        error: None,
                    },
                    Err(err) => CoachResponse {
                        ok: false,
                        provider_used: "ChatGPT Subscription (OAuth)".to_string(),
                        model_used: Some(model.to_string()),
                        answer: None,
                        error: Some(err),
                    },
                }
            }
            Err(err) => CoachResponse {
                ok: false,
                provider_used: "ChatGPT Subscription (OAuth)".to_string(),
                model_used: None,
                answer: None,
                error: Some(err),
            },
        },
        "openai_api" => match get_secret("openai_api_key") {
            Some(key) => {
                let model = if config.openai_model.trim().is_empty() {
                    "gpt-4.1-mini"
                } else {
                    config.openai_model.trim()
                };
                match call_openai_compatible(
                    "https://api.openai.com/v1",
                    Some(&key),
                    model,
                    &user_prompt,
                )
                .await
                {
                    Ok(answer) => CoachResponse {
                        ok: true,
                        provider_used: "OpenAI API".to_string(),
                        model_used: Some(model.to_string()),
                        answer: Some(answer),
                        error: None,
                    },
                    Err(err) => CoachResponse {
                        ok: false,
                        provider_used: "OpenAI API".to_string(),
                        model_used: Some(model.to_string()),
                        answer: None,
                        error: Some(err),
                    },
                }
            }
            None => CoachResponse {
                ok: false,
                provider_used: "OpenAI API".to_string(),
                model_used: None,
                answer: None,
                error: Some("No OpenAI API key saved. Add one in Settings → AI Coach.".to_string()),
            },
        },
        "gemini_api" => match get_secret("gemini_api_key") {
            Some(key) => {
                let model = if config.gemini_model.trim().is_empty() {
                    "gemini-2.5-flash"
                } else {
                    config.gemini_model.trim()
                };
                match call_gemini(&key, model, &user_prompt).await {
                    Ok(answer) => CoachResponse {
                        ok: true,
                        provider_used: "Google Gemini API".to_string(),
                        model_used: Some(model.to_string()),
                        answer: Some(answer),
                        error: None,
                    },
                    Err(err) => CoachResponse {
                        ok: false,
                        provider_used: "Google Gemini API".to_string(),
                        model_used: Some(model.to_string()),
                        answer: None,
                        error: Some(err),
                    },
                }
            }
            None => CoachResponse {
                ok: false,
                provider_used: "Google Gemini API".to_string(),
                model_used: None,
                answer: None,
                error: Some("No Gemini API key saved. Add one in Settings → AI Coach.".to_string()),
            },
        },
        "anthropic_api" => match get_secret("anthropic_api_key") {
            Some(key) => {
                let model = if config.anthropic_model.trim().is_empty() {
                    "claude-3-5-haiku-latest"
                } else {
                    config.anthropic_model.trim()
                };
                match call_anthropic(&key, model, &user_prompt).await {
                    Ok(answer) => CoachResponse {
                        ok: true,
                        provider_used: "Anthropic API".to_string(),
                        model_used: Some(model.to_string()),
                        answer: Some(answer),
                        error: None,
                    },
                    Err(err) => CoachResponse {
                        ok: false,
                        provider_used: "Anthropic API".to_string(),
                        model_used: Some(model.to_string()),
                        answer: None,
                        error: Some(err),
                    },
                }
            }
            None => CoachResponse {
                ok: false,
                provider_used: "Anthropic API".to_string(),
                model_used: None,
                answer: None,
                error: Some(
                    "No Anthropic API key saved. Add one in Settings → AI Coach.".to_string(),
                ),
            },
        },
        "local_llm" => {
            let base = if config.local_base_url.trim().is_empty() {
                "http://127.0.0.1:11434/v1"
            } else {
                config.local_base_url.trim()
            };
            let model = if config.local_model.trim().is_empty() {
                "llama3.2"
            } else {
                config.local_model.trim()
            };
            match call_openai_compatible(base, None, model, &user_prompt).await {
                Ok(answer) => CoachResponse {
                    ok: true,
                    provider_used: "Local LLM".to_string(),
                    model_used: Some(model.to_string()),
                    answer: Some(answer),
                    error: None,
                },
                Err(err) => CoachResponse {
                    ok: false,
                    provider_used: "Local LLM".to_string(),
                    model_used: Some(model.to_string()),
                    answer: None,
                    error: Some(format!(
                        "{err}\nMake sure Ollama or LM Studio is running at {base}."
                    )),
                },
            }
        }
        other => CoachResponse {
            ok: false,
            provider_used: other.to_string(),
            model_used: None,
            answer: None,
            error: Some(format!("Unknown AI provider: {other}")),
        },
    }
}

/// Discovers installed models on a local OpenAI-compatible server (Ollama or LM Studio).
pub async fn discover_local_models(base_url: String) -> Result<Vec<String>, String> {
    let base = base_url.trim().trim_end_matches('/');
    let http = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(4))
        .build()
        .map_err(|e| e.to_string())?;

    // Try OpenAI-compatible /models first (works for both Ollama /v1 and LM Studio /v1)
    let models_url = format!("{base}/models");
    if let Ok(res) = http.get(&models_url).send().await {
        if res.status().is_success() {
            if let Ok(val) = res.json::<serde_json::Value>().await {
                if let Some(arr) = val.get("data").and_then(|d| d.as_array()) {
                    let names: Vec<String> = arr
                        .iter()
                        .filter_map(|m| m.get("id").and_then(|i| i.as_str()).map(String::from))
                        .collect();
                    if !names.is_empty() {
                        return Ok(names);
                    }
                }
            }
        }
    }

    // Fallback to Ollama native /api/tags
    let ollama_root = base.trim_end_matches("/v1");
    let tags_url = format!("{ollama_root}/api/tags");
    let res = http
        .get(&tags_url)
        .send()
        .await
        .map_err(|e| format!("Could not reach local LLM server at {base}: {e}"))?;
    let val: serde_json::Value = res.json().await.map_err(|e| e.to_string())?;
    let names = val
        .get("models")
        .and_then(|m| m.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|m| m.get("name").and_then(|n| n.as_str()).map(String::from))
                .collect::<Vec<String>>()
        })
        .unwrap_or_default();

    Ok(names)
}
