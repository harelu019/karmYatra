//! Google desktop OAuth: system browser, ephemeral IPv4 loopback, PKCE and state.
//! Tokens and authorization codes stay in memory and are never logged.
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
use tauri_plugin_opener::OpenerExt;
use tauri::Manager;
use url::Url;

const CLIENT_ID: &str = "664744074166-ii0vgp26al0r0msmhd7musqol7kuae2e.apps.googleusercontent.com";
const CALENDAR_SCOPE: &str = "https://www.googleapis.com/auth/calendar.events.owned.readonly";
static IN_PROGRESS: AtomicBool = AtomicBool::new(false);

struct AuthGuard;
impl Drop for AuthGuard {
    fn drop(&mut self) { IN_PROGRESS.store(false, Ordering::Release); }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleTokens {
    id_token: String,
    access_token: String,
    scope: String,
}

#[derive(Deserialize)]
struct TokenResponse {
    id_token: Option<String>,
    access_token: Option<String>,
    scope: Option<String>,
    error: Option<String>,
}

#[derive(Deserialize)]
struct DesktopClientFile { installed: DesktopClient }
#[derive(Deserialize)]
struct DesktopClient { client_id: String, client_secret: String }

fn client_secret(app: &tauri::AppHandle) -> Result<String, String> {
    if let Some(secret) = option_env!("KARMYATRA_GOOGLE_CLIENT_SECRET").filter(|s| !s.is_empty()) {
        return Ok(secret.to_string());
    }
    let path = app.path().app_config_dir().map_err(|_| "Could not locate karmyatra.'s configuration folder.")?.join("google-oauth-client.json");
    let bytes = std::fs::read(&path).map_err(|_| format!("Google sign-in needs its Desktop OAuth client configuration. Save the downloaded Desktop client JSON at {}.", path.display()))?;
    let config: DesktopClientFile = serde_json::from_slice(&bytes).map_err(|_| "The Google client configuration is invalid. Use the downloaded Desktop app JSON file.")?;
    if config.installed.client_id != CLIENT_ID || config.installed.client_secret.is_empty() {
        return Err("The Google client configuration does not match karmyatra.'s Desktop client ID.".into());
    }
    Ok(config.installed.client_secret)
}

fn random_string() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

fn authorization_url(redirect: &str, state: &str, verifier: &str, calendar: bool) -> Url {
    let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
    let scope = if calendar { format!("openid email profile {CALENDAR_SCOPE}") } else { "openid email profile".into() };
    url.query_pairs_mut().extend_pairs([
        ("client_id", CLIENT_ID), ("redirect_uri", redirect), ("response_type", "code"),
        ("scope", &scope), ("state", state), ("code_challenge", &challenge(verifier)),
        ("code_challenge_method", "S256"), ("access_type", "online"),
        ("prompt", if calendar { "consent select_account" } else { "select_account" }),
    ]);
    url
}

// Reject foreign requests without consuming the real callback (e.g. /favicon.ico).
fn callback_code(target: &str, expected_state: &str) -> Result<Option<String>, String> {
    if !target.starts_with("/oauth/callback?") { return Ok(None); }
    let url = Url::parse(&format!("http://127.0.0.1{target}")).map_err(|_| "Invalid Google callback.")?;
    let pairs: Vec<_> = url.query_pairs().collect();
    let states: Vec<_> = pairs.iter().filter(|(key, _)| key == "state").collect();
    if states.len() != 1 || states[0].1 != expected_state { return Ok(None); }
    if let Some((_, error)) = pairs.iter().find(|(key, _)| key == "error") {
        return Err(if error == "access_denied" { "Google sign-in was cancelled." } else { "Google declined the authorization request. Check the OAuth consent configuration." }.into());
    }
    let codes: Vec<_> = pairs.iter().filter(|(key, _)| key == "code").collect();
    if codes.len() != 1 || codes[0].1.is_empty() { return Err("Google did not return an authorization code.".into()); }
    Ok(Some(codes[0].1.to_string()))
}

fn reply(stream: &mut TcpStream, status: &str, message: &str) {
    let body = format!("<!doctype html><html><head><meta charset=\"utf-8\"><title>karmyatra.</title></head><body><h1>karmyatra.</h1><p>{message}</p></body></html>");
    let _ = write!(stream, "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n{body}", body.len());
}

fn wait_for_code(listener: TcpListener, state: &str, timeout: Duration) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|_| "Could not start the Google sign-in callback.")?;
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        match listener.accept() {
            Ok((mut stream, peer)) => {
                if !peer.ip().is_loopback() { continue; }
                let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
                let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
                let mut request = Vec::new();
                let mut buffer = [0u8; 1024];
                let read_deadline = Instant::now() + Duration::from_secs(3);
                while request.len() < 16_384 && Instant::now() < read_deadline && !request.windows(4).any(|w| w == b"\r\n\r\n") {
                    match stream.read(&mut buffer) {
                        Ok(0) | Err(_) => break,
                        Ok(count) => request.extend_from_slice(&buffer[..count]),
                    }
                }
                let request = String::from_utf8_lossy(&request);
                let mut parts = request.lines().next().unwrap_or("").split_whitespace();
                let result = if parts.next() == Some("GET") { callback_code(parts.next().unwrap_or(""), state) } else { Ok(None) };
                match result {
                    Ok(Some(code)) => {
                        reply(&mut stream, "200 OK", "Google authorization received. Return to karmyatra. to finish signing in. You can close this tab.");
                        return Ok(code);
                    }
                    Err(error) => { reply(&mut stream, "400 Bad Request", "Authorization was not completed. Return to karmyatra. and try again."); return Err(error); }
                    Ok(None) => reply(&mut stream, "400 Bad Request", "This request does not match the active karmyatra. sign-in. Return to the app."),
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(50)),
            Err(_) => return Err("Could not receive the Google sign-in callback.".into()),
        }
    }
    Err("Google sign-in timed out. Return to karmyatra. and try again.".into())
}

fn authorize(app: tauri::AppHandle, calendar: bool) -> Result<GoogleTokens, String> {
    let _guard = AuthGuard;
    let secret = client_secret(&app)?;
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|_| "Could not open a local Google sign-in callback. Check your firewall.")?;
    let port = listener.local_addr().map_err(|_| "Could not read the callback address.")?.port();
    let redirect = format!("http://127.0.0.1:{port}/oauth/callback");
    let state = random_string();
    let verifier = random_string();
    let url = authorization_url(&redirect, &state, &verifier, calendar);
    app.opener().open_url(url.as_str(), None::<&str>).map_err(|_| "Could not open your default browser for Google sign-in.")?;
    let code = wait_for_code(listener, &state, Duration::from_secs(180))?;
    let client = reqwest::blocking::Client::builder().timeout(Duration::from_secs(30)).redirect(reqwest::redirect::Policy::none()).build().map_err(|_| "Could not start the secure Google connection.")?;
    let form = [("client_id", CLIENT_ID), ("client_secret", secret.as_str()), ("code", code.as_str()), ("code_verifier", verifier.as_str()), ("redirect_uri", redirect.as_str()), ("grant_type", "authorization_code")];
    let response = client.post("https://oauth2.googleapis.com/token").form(&form).send().map_err(|_| "Could not reach Google to finish sign-in. Check your connection.")?;
    let success = response.status().is_success();
    let tokens: TokenResponse = response.json().map_err(|_| "Google returned an unexpected sign-in response.")?;
    if !success {
        return Err(match tokens.error.as_deref() {
            Some("invalid_client" | "invalid_request") => "Google rejected the Desktop OAuth client configuration. Confirm the client is a Desktop app; this client may also require its desktop client secret in the native build.",
            Some("invalid_grant") => "Google sign-in expired or could not be verified. Try again.",
            _ => "Google could not complete sign-in. Check the OAuth client and consent configuration.",
        }.into());
    }
    let scope = tokens.scope.unwrap_or_default();
    if calendar && !scope.split_whitespace().any(|s| s == CALENDAR_SCOPE) { return Err("Google Calendar read access was not granted. Reconnect and approve Calendar access.".into()); }
    Ok(GoogleTokens {
        id_token: tokens.id_token.filter(|s| !s.is_empty()).ok_or("Google did not return an identity token.")?,
        access_token: tokens.access_token.filter(|s| !s.is_empty()).ok_or("Google did not return an access token.")?,
        scope,
    })
}

#[tauri::command]
pub async fn google_oauth(app: tauri::AppHandle, window: tauri::WebviewWindow, calendar: bool) -> Result<GoogleTokens, String> {
    if window.label() != "main" { return Err("Google sign-in is only available in the main window.".into()); }
    IN_PROGRESS.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire).map_err(|_| "Google sign-in is already open in your browser. Complete it or wait for it to time out.")?;
    tauri::async_runtime::spawn_blocking(move || authorize(app, calendar)).await.map_err(|_| "Google sign-in could not complete.".to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pkce_matches_rfc7636_vector() {
        assert_eq!(challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }
    #[test]
    fn callback_requires_exact_path_and_unique_matching_state() {
        assert_eq!(callback_code("/oauth/callback?state=expected&code=abc%2Bdef", "expected").unwrap(), Some("abc+def".into()));
        for path in ["/favicon.ico", "/oauth/callback?state=wrong&code=abc", "/oauth/callback?state=expected&state=other&code=abc", "/other?state=expected&code=abc"] {
            assert_eq!(callback_code(path, "expected").unwrap(), None);
        }
        assert!(callback_code("/oauth/callback?state=expected&error=access_denied", "expected").is_err());
        assert!(callback_code("/oauth/callback?state=expected&code=a&code=b", "expected").is_err());
    }
    #[test]
    fn login_does_not_request_calendar_and_calendar_requires_explicit_consent() {
        let login = authorization_url("http://127.0.0.1:54321/oauth/callback", "state", "verifier", false);
        let params: std::collections::HashMap<_, _> = login.query_pairs().into_owned().collect();
        assert_eq!(params["code_challenge_method"], "S256");
        assert_eq!(params["scope"], "openid email profile");
        let calendar = authorization_url("http://127.0.0.1:54321/oauth/callback", "state", "verifier", true);
        assert!(calendar.query_pairs().any(|(key, value)| key == "scope" && value.contains(CALENDAR_SCOPE)));
    }
    #[test]
    fn loopback_receives_authorization_after_rejecting_unrelated_request() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let thread = std::thread::spawn(move || wait_for_code(listener, "expected", Duration::from_secs(3)));
        for path in ["/favicon.ico", "/oauth/callback?state=expected&code=authorized"] {
            let mut stream = TcpStream::connect(addr).unwrap();
            write!(stream, "GET {path} HTTP/1.1\r\nHost: {addr}\r\n\r\n").unwrap();
            let mut response = String::new();
            stream.read_to_string(&mut response).unwrap();
            assert!(response.contains("karmyatra."));
        }
        assert_eq!(thread.join().unwrap().unwrap(), "authorized");
    }
}
