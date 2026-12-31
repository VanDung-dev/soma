use super::client::Center;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use reqwest::Url;
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{AppHandle, State, WebviewWindow};
use tiny_http::{Header, Request, Response, Server};

const GOOGLE: &str = "https://accounts.google.com/";
const SIGN_IN_TIME: Duration = Duration::from_secs(5 * 60);
const PAGE: &str = "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><meta name=\"color-scheme\" content=\"light dark\"><title>Soma</title><style>body{display:grid;place-items:center;min-height:90vh;font:18px/1.5 Lato,system-ui,sans-serif;text-align:center}</style></head><body><p>";

#[derive(Default)]
pub struct SignIn(Mutex<Option<Arc<Server>>>);

impl SignIn {
    fn finish(&self, server: &Arc<Server>) {
        let mut current = self.0.lock().unwrap_or_else(|error| error.into_inner());
        if current
            .as_ref()
            .is_some_and(|active| Arc::ptr_eq(active, server))
        {
            *current = None;
        }
    }

    fn replace(&self, server: Option<Arc<Server>>) {
        let mut current = self.0.lock().unwrap_or_else(|error| error.into_inner());
        if let Some(previous) = std::mem::replace(&mut *current, server) {
            previous.unblock();
        }
    }
}

#[derive(Deserialize)]
pub struct BrowserMessages {
    done: String,
    failed: String,
}

#[derive(Deserialize)]
struct Challenge {
    url: String,
    nonce: String,
}

#[derive(Deserialize)]
struct Session {
    token: String,
}

impl Center {
    async fn sign_in(
        &self,
        server: Arc<Server>,
        messages: &BrowserMessages,
        open: impl FnOnce(&str) -> Result<(), String>,
    ) -> Result<(), String> {
        let host = server
            .server_addr()
            .to_ip()
            .ok_or("unavailable")?
            .to_string();
        let redirect = format!("http://{host}/");
        let (state, verifier) = (random_text()?, random_text()?);
        let challenge: Challenge = self
            .login(
                "/v1/auth/desktop/challenge",
                json!({
                    "state": state,
                    "code_challenge": URL_SAFE_NO_PAD.encode(Sha256::digest(&verifier)),
                    "redirect_uri": redirect,
                }),
            )
            .await?;
        if !challenge.url.starts_with(GOOGLE) {
            return Err("unavailable".into());
        }
        open(&challenge.url)?;
        let deadline = Instant::now() + SIGN_IN_TIME;
        let (request, code) = tauri::async_runtime::spawn_blocking(move || {
            wait_for_code(&server, &host, &state, deadline)
        })
        .await
        .map_err(|error| error.to_string())?
        .ok_or_else(|| {
            if Instant::now() < deadline {
                "cancelled"
            } else {
                "invalid_login"
            }
        })?;
        let result = match code {
            Some(code) => {
                self.finish(json!({
                    "code": code,
                    "code_verifier": verifier,
                    "redirect_uri": redirect,
                    "nonce": challenge.nonce,
                }))
                .await
            }
            None => Err("invalid_login".into()),
        };
        respond(
            request,
            if result.is_ok() {
                &messages.done
            } else {
                &messages.failed
            },
        );
        result
    }

    async fn finish(&self, login: Value) -> Result<(), String> {
        let session: Session = self.login("/v1/auth/desktop/session", login).await?;
        self.remember(&session.token)
    }
}

pub(super) fn random_text() -> Result<String, String> {
    let mut bytes = [0; 32];
    getrandom::fill(&mut bytes).map_err(|error| error.to_string())?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn wait_for_code(
    server: &Server,
    host: &str,
    state: &str,
    deadline: Instant,
) -> Option<(Request, Option<String>)> {
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        let request = server.recv_timeout(remaining).ok()??;
        if let Some(code) = login_reply(&request, host, state) {
            return Some((request, code));
        }
        let _ = request.respond(Response::empty(404));
    }
}

fn login_reply(request: &Request, host: &str, state: &str) -> Option<Option<String>> {
    let host_matches = request
        .headers()
        .iter()
        .any(|header| header.field.equiv("Host") && header.value.as_str() == host);
    let url = Url::parse(&format!("http://{host}{}", request.url())).ok()?;
    let value = |name: &str| {
        url.query_pairs()
            .find(|(key, _)| key == name)
            .map(|(_, value)| value.into_owned())
    };
    (host_matches && url.path() == "/" && value("state").as_deref() == Some(state))
        .then(|| value("code"))
}

fn respond(request: Request, message: &str) {
    let text = message.replace('&', "&amp;").replace('<', "&lt;");
    let mut response = Response::from_string(format!("{PAGE}{text}</p></body></html>"));
    for (name, value) in [
        ("Content-Type", "text/html; charset=utf-8"),
        ("Cache-Control", "no-store"),
        ("Referrer-Policy", "no-referrer"),
        (
            "Content-Security-Policy",
            "default-src 'none'; style-src 'unsafe-inline'",
        ),
    ] {
        response.add_header(Header::from_bytes(name, value).expect("Static header is valid"));
    }
    let _ = request.respond(response);
}

#[tauri::command]
pub async fn load_account(app: AppHandle) -> Result<Option<Value>, String> {
    Center::open(&app)?.get("/v1/me").await
}

#[tauri::command]
pub async fn load_logins(app: AppHandle) -> Result<Option<Value>, String> {
    Center::open(&app)?.get("/v1/logins").await
}

#[tauri::command]
pub async fn sign_in(
    app: AppHandle,
    window: WebviewWindow,
    attempts: State<'_, SignIn>,
    messages: BrowserMessages,
) -> Result<(), String> {
    let server = Arc::new(Server::http(("127.0.0.1", 0)).map_err(|error| error.to_string())?);
    attempts.replace(Some(server.clone()));
    let result = Center::open(&app)?
        .sign_in(server.clone(), &messages, |url| {
            tauri_plugin_opener::open_url(url, None::<&str>).map_err(|error| error.to_string())
        })
        .await;
    attempts.finish(&server);
    if result.is_ok() {
        let _ = window.set_focus();
    }
    result
}

#[tauri::command]
pub fn cancel_sign_in(attempts: State<'_, SignIn>) {
    attempts.replace(None);
}

#[tauri::command]
pub async fn request_verification(
    app: AppHandle,
    school: String,
    role: String,
) -> Result<(), String> {
    Center::open(&app)?
        .request_verification(&school, &role)
        .await
}

#[tauri::command]
pub async fn sign_out(app: AppHandle) -> Result<(), String> {
    Center::open(&app)?.sign_out().await
}

#[cfg(test)]
#[path = "account_tests.rs"]
mod tests;
