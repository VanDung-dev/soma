use super::*;
use crate::storage::write_file;
use reqwest::Client;
use std::{fs, path::Path, sync::mpsc, thread};
use tauri::async_runtime::block_on;

fn messages() -> BrowserMessages {
    BrowserMessages {
        done: "Done <now>".into(),
        failed: "Failed".into(),
    }
}

fn signed_in(center: &Center) -> Result<Option<Value>, String> {
    block_on(center.get("/v1/me"))
}

fn get(url: String) -> (u16, String) {
    block_on(async {
        let response = Client::new().get(url).send().await.unwrap();
        (response.status().as_u16(), response.text().await.unwrap())
    })
}

fn center(data: &Path) -> (Center, mpsc::Receiver<(String, Value, Option<String>)>) {
    let server = Server::http(("127.0.0.1", 0)).unwrap();
    let address = format!("http://{}", server.server_addr());
    let (sender, requests) = mpsc::channel();
    thread::spawn(move || {
        for mut request in server.incoming_requests() {
            let mut body = String::new();
            request.as_reader().read_to_string(&mut body).unwrap();
            let body: Value = serde_json::from_str(&body).unwrap_or(Value::Null);
            let token = request
                .headers()
                .iter()
                .find(|header| header.field.equiv("Authorization"))
                .map(|header| header.value.to_string());
            let named = request
                .headers()
                .iter()
                .any(|header| header.field.equiv("X-Device-Name"));
            let (status, reply) = match request.url() {
                "/v1/auth/desktop/challenge" => (
                    200,
                    json!({"nonce": "nonce", "url": format!("{GOOGLE}?state={}&redirect_uri={}",
                        body["state"].as_str().unwrap(), body["redirect_uri"].as_str().unwrap())}),
                ),
                "/v1/auth/desktop/session" if body["code"] == "locked" => {
                    (403, json!({"error": "account_locked"}))
                }
                "/v1/auth/desktop/session" if !named => (400, json!({"error": "invalid_request"})),
                "/v1/auth/desktop/session" => (200, json!({"token": "secret-token"})),
                "/v1/me" if token.as_deref() == Some("Bearer secret-token") => {
                    (200, json!({"email": "student@example.edu"}))
                }
                "/v1/verifications" if body["school"] == "Known" => {
                    (409, json!({"error": "verification_exists"}))
                }
                "/v1/verifications" => (201, json!({"status": "pending"})),
                "/v1/auth/logout" => (204, Value::Null),
                _ => (401, json!({"error": "unauthorized"})),
            };
            sender
                .send((request.url().to_owned(), body, token))
                .unwrap();
            let _ =
                request.respond(Response::from_string(reply.to_string()).with_status_code(status));
        }
    });
    (Center::new(&address, data).unwrap(), requests)
}

fn sign_in(center: &Center, reply: &'static str) -> (Result<(), String>, (u16, String)) {
    let server = Arc::new(Server::http(("127.0.0.1", 0)).unwrap());
    let mut browser = None;
    let result = block_on(center.sign_in(server, &messages(), |url| {
        let url = Url::parse(url).unwrap();
        let query = |name: &str| {
            url.query_pairs()
                .find(|(key, _)| key == name)
                .unwrap()
                .1
                .into_owned()
        };
        let (redirect, state) = (query("redirect_uri"), query("state"));
        browser = Some(thread::spawn(move || {
            assert_eq!(get(format!("{redirect}?code=x&state=wrong")).0, 404);
            assert_eq!(get(format!("{redirect}other?code=x&state={state}")).0, 404);
            let other_host = redirect.replace("127.0.0.1", "localhost");
            if let Ok(response) = block_on(
                Client::new()
                    .get(format!("{other_host}?code=x&state={state}"))
                    .send(),
            ) {
                assert_eq!(response.status(), 404);
            }
            get(format!("{redirect}?{reply}&state={state}"))
        }));
        Ok(())
    }));
    (result, browser.unwrap().join().unwrap())
}

#[test]
fn signs_in_through_the_browser_and_keeps_the_session_private() {
    let data = tempfile::tempdir().unwrap();
    let session = data.path().join("session");
    let (center, requests) = center(data.path());
    assert_eq!(signed_in(&center), Ok(None));

    let (result, (status, page)) = sign_in(&center, "code=good");
    assert_eq!((result, status), (Ok(()), 200));
    assert!(page.contains("Done &lt;now>"));
    let (_, challenge, _) = requests.recv().unwrap();
    let (_, login, _) = requests.recv().unwrap();
    assert_eq!(login["nonce"], "nonce");
    assert_eq!(login["redirect_uri"], challenge["redirect_uri"]);
    assert_eq!(
        challenge["code_challenge"],
        URL_SAFE_NO_PAD.encode(Sha256::digest(login["code_verifier"].as_str().unwrap()))
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(&session).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
    }

    let account = signed_in(&center).unwrap().unwrap();
    assert_eq!(account["email"], "student@example.edu");
    let _ = requests.recv().unwrap();
    let verify = |school| block_on(center.request_verification(school, "student"));
    assert_eq!(verify("Đại học Y"), Ok(()));
    let (path, body, token) = requests.recv().unwrap();
    assert_eq!(
        (path.as_str(), body, token.as_deref()),
        (
            "/v1/verifications",
            json!({"school": "Đại học Y", "role": "student"}),
            Some("Bearer secret-token")
        )
    );
    assert_eq!(verify("Known"), Err("verification_exists".into()));
    assert_eq!(block_on(center.sign_out()), Ok(()));
    assert!(!session.exists());

    write_file(&session, b"revoked").unwrap();
    assert_eq!(signed_in(&center), Ok(None));
    assert!(!session.exists());
}

#[test]
fn refused_and_cancelled_sign_ins_leave_no_session() {
    let data = tempfile::tempdir().unwrap();
    let session = data.path().join("session");
    let (center, _requests) = center(data.path());
    for (reply, error) in [
        ("error=access_denied", "invalid_login"),
        ("code=locked", "account_locked"),
    ] {
        let (result, (_, page)) = sign_in(&center, reply);
        assert_eq!(result, Err(error.into()));
        assert!(page.contains("Failed"));
    }

    let attempts = SignIn::default();
    let server = Arc::new(Server::http(("127.0.0.1", 0)).unwrap());
    attempts.replace(Some(server.clone()));
    let result = block_on(center.sign_in(server, &messages(), |_| {
        attempts.replace(None);
        Ok(())
    }));
    assert_eq!(result, Err("cancelled".into()));
    assert!(!session.exists());

    let offline = Center::new("http://127.0.0.1:9", data.path()).unwrap();
    write_file(&session, b"kept").unwrap();
    assert_eq!(signed_in(&offline), Err("unavailable".into()));
    assert!(session.exists());
}
