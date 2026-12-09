use crate::secrets::{
    get_or_create_host_id, load_chatgpt_tokens, save_chatgpt_tokens, ChatGPTOAuthTokens,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::RngCore;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use url::Url;

const OPENAI_AUTH_URL: &str = "https://auth.openai.com/api/accounts/authorize";
const OPENAI_TOKEN_URL: &str = "https://auth.openai.com/api/accounts/oauth/token";

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
    id_token: Option<String>,
}

fn now_epoch() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn generate_pkce() -> (String, String) {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    let verifier = URL_SAFE_NO_PAD.encode(bytes);
    let mut hasher = Sha256::new();
    hasher.update(verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(hasher.finalize());
    (verifier, challenge)
}

fn extract_email_from_jwt(jwt: &str) -> Option<String> {
    let parts: Vec<&str> = jwt.split('.').collect();
    if parts.len() < 2 {
        return None;
    }
    let decoded = URL_SAFE_NO_PAD.decode(parts[1]).ok()?;
    let v: serde_json::Value = serde_json::from_slice(&decoded).ok()?;
    v.get("email")
        .and_then(|e| e.as_str())
        .map(|s| s.to_string())
}

/// Starts the official "Sign in with ChatGPT" OAuth 2.0 + PKCE flow via a loopback redirect.
pub async fn start_chatgpt_oauth_flow(
    client_id: String,
    open_browser: impl FnOnce(&str) -> Result<(), String>,
) -> Result<ChatGPTOAuthTokens, String> {
    if client_id.trim().is_empty() {
        return Err(
            "An OpenAI OAuth Client ID (e.g. oaiapp_...) is required for 'Sign in with ChatGPT'. Register a desktop OAuth app in your OpenAI Platform dashboard or use an API key / Local LLM instead."
                .to_string(),
        );
    }

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to bind local OAuth callback port: {e}"))?;
    let port = listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");

    let (verifier, challenge) = generate_pkce();
    let state = uuid::Uuid::new_v4().to_string();
    let host_id = get_or_create_host_id();

    let mut auth_url = Url::parse(OPENAI_AUTH_URL).map_err(|e| e.to_string())?;
    auth_url
        .query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", client_id.trim())
        .append_pair("redirect_uri", &redirect_uri)
        .append_pair(
            "scope",
            "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
        )
        .append_pair("resource", "https://api.openai.com/v1")
        .append_pair("code_challenge", &challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", &state)
        .append_pair("ext_agent_host_id", &host_id);

    open_browser(auth_url.as_str())?;

    // Wait up to 3 minutes for the browser callback
    let (mut socket, _) = tokio::time::timeout(
        std::time::Duration::from_secs(180),
        listener.accept(),
    )
    .await
    .map_err(|_| "Sign in with ChatGPT timed out after 3 minutes.".to_string())?
    .map_err(|e| format!("OAuth callback connection error: {e}"))?;

    let mut buf = [0u8; 4096];
    let n = socket.read(&mut buf).await.map_err(|e| e.to_string())?;
    let request = String::from_utf8_lossy(&buf[..n]);
    let first_line = request.lines().next().unwrap_or("");
    let path_and_query = first_line.split_whitespace().nth(1).unwrap_or("/");
    let parsed = Url::parse(&format!("http://127.0.0.1:{port}{path_and_query}"))
        .map_err(|e| e.to_string())?;

    let mut code: Option<String> = None;
    let mut returned_state: Option<String> = None;
    let mut error_param: Option<String> = None;

    for (k, v) in parsed.query_pairs() {
        match k.as_ref() {
            "code" => code = Some(v.into_owned()),
            "state" => returned_state = Some(v.into_owned()),
            "error" | "error_description" => error_param = Some(v.into_owned()),
            _ => {}
        }
    }

    let html_body = if code.is_some() && returned_state.as_deref() == Some(&state) {
        "<html><body style='background:#0c0a09;color:#f5f5f4;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh'><div><h2 style='color:#f59e0b'>PoE2 GearMaster Connected</h2><p>You can close this browser tab and return to PoE2 GearMaster.</p></div></body></html>"
    } else {
        "<html><body style='background:#0c0a09;color:#f5f5f4;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh'><div><h2 style='color:#ef4444'>Sign-In Cancelled or Failed</h2><p>You can close this tab and try again in PoE2 GearMaster.</p></div></body></html>"
    };

    let response = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html_body.len(),
        html_body
    );
    let _ = socket.write_all(response.as_bytes()).await;

    if let Some(err) = error_param {
        return Err(format!("OpenAI OAuth error: {err}"));
    }
    if returned_state.as_deref() != Some(&state) {
        return Err("OAuth state mismatch — please try signing in again.".to_string());
    }
    let auth_code = code.ok_or_else(|| "Missing authorization code from OpenAI.".to_string())?;

    // Exchange authorization code for access + refresh tokens
    let http = reqwest::Client::new();
    let res = http
        .post(OPENAI_TOKEN_URL)
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", client_id.trim()),
            ("code", auth_code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("code_verifier", verifier.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Token exchange network error: {e}"))?;

    if !res.status().is_success() {
        let txt = res.text().await.unwrap_or_default();
        return Err(format!("Token exchange failed: {txt}"));
    }

    let token_res: TokenResponse = res
        .json()
        .await
        .map_err(|e| format!("Invalid token JSON: {e}"))?;

    let email = token_res
        .id_token
        .as_deref()
        .and_then(extract_email_from_jwt);

    let tokens = ChatGPTOAuthTokens {
        access_token: token_res.access_token,
        refresh_token: token_res.refresh_token,
        expires_at: now_epoch() + token_res.expires_in.unwrap_or(3600),
        email,
    };

    save_chatgpt_tokens(&tokens)?;
    Ok(tokens)
}

/// Returns a valid ChatGPT OAuth access token, refreshing automatically if close to expiry.
pub async fn get_valid_chatgpt_access_token(client_id: &str) -> Result<String, String> {
    let tokens = load_chatgpt_tokens().ok_or_else(|| {
        "Not signed in with ChatGPT. Open Settings → AI Coach to connect your account.".to_string()
    })?;

    // Still valid with 60s buffer
    if tokens.expires_at > now_epoch() + 60 {
        return Ok(tokens.access_token);
    }

    let refresh_token = tokens.refresh_token.ok_or_else(|| {
        "ChatGPT session expired and no refresh token is available. Please sign in again.".to_string()
    })?;

    let http = reqwest::Client::new();
    let res = http
        .post(OPENAI_TOKEN_URL)
        .form(&[
            ("grant_type", "refresh_token"),
            ("client_id", client_id.trim()),
            ("refresh_token", refresh_token.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Token refresh network error: {e}"))?;

    if !res.status().is_success() {
        let txt = res.text().await.unwrap_or_default();
        return Err(format!("Failed to refresh ChatGPT session ({txt}). Please sign in again."));
    }

    let token_res: TokenResponse = res
        .json()
        .await
        .map_err(|e| format!("Invalid refresh JSON: {e}"))?;

    let updated = ChatGPTOAuthTokens {
        access_token: token_res.access_token.clone(),
        refresh_token: token_res.refresh_token.or(Some(refresh_token)),
        expires_at: now_epoch() + token_res.expires_in.unwrap_or(3600),
        email: tokens.email,
    };
    save_chatgpt_tokens(&updated)?;
    Ok(updated.access_token)
}
