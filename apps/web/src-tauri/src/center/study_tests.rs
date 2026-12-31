use crate::center::client::{Center, StudyCopy};
use reqwest::StatusCode;
use std::{
    sync::{Arc, Mutex},
    thread,
};
use tauri::async_runtime::block_on;
use tiny_http::{Header, Method, Request, Response, Server};

fn center(address: &str, token: &str) -> (Center, tempfile::TempDir) {
    let data = tempfile::tempdir().unwrap();
    let center = Center::new(address, data.path()).unwrap();
    center.remember(token).unwrap();
    (center, data)
}

fn value(request: &Request, name: &'static str) -> Option<String> {
    let header = request
        .headers()
        .iter()
        .find(|header| header.field.equiv(name))?;
    Some(header.value.to_string())
}

type Stored = Arc<Mutex<Option<(u32, String, Vec<u8>)>>>;

fn serve() -> (String, Stored) {
    let server = Server::http(("127.0.0.1", 0)).unwrap();
    let address = format!("http://{}", server.server_addr());
    let stored = Stored::default();
    let shared = stored.clone();
    thread::spawn(move || {
        for mut request in server.incoming_requests() {
            let mut stored = shared.lock().unwrap();
            let etag = stored
                .as_ref()
                .map(|(revision, ..)| format!("\"{revision}\""));
            let mut body = Vec::new();
            request.as_reader().read_to_end(&mut body).unwrap();
            let mut reply = "{}";
            let mut headers = Vec::new();
            let status = if value(&request, "Authorization").as_deref() != Some("Bearer good") {
                StatusCode::UNAUTHORIZED
            } else if *request.method() == Method::Head {
                match &*stored {
                    None => StatusCode::NOT_FOUND,
                    Some((_, hash, _)) => {
                        headers.push(("ETag", etag.unwrap()));
                        headers.push(("X-Content-SHA256", hash.clone()));
                        StatusCode::OK
                    }
                }
            } else if *request.method() == Method::Get && request.url() == "/v1/study?cursor=" {
                reply = r#"{"items":[],"next_cursor":""}"#;
                StatusCode::OK
            } else if request.url() == "/v1/trash?cursor=" {
                reply = r#"{"items":[{"id":"heart"}],"next_cursor":""}"#;
                StatusCode::OK
            } else if request.url() == "/v1/trash/heart/restore" {
                assert_eq!(*request.method(), Method::Post);
                StatusCode::NO_CONTENT
            } else if request.url() == "/v1/trash/heart" {
                assert_eq!(*request.method(), Method::Delete);
                assert_eq!(value(&request, "If-Match").as_deref(), Some("\"2\""));
                reply = r#"{"error":"not_found"}"#;
                StatusCode::NOT_FOUND
            } else if *request.method() != Method::Put {
                assert_eq!(value(&request, "If-Match"), etag);
                if *request.method() == Method::Get {
                    let (_, _, bytes) = stored.as_ref().unwrap();
                    let _ = request.respond(Response::from_data(bytes.clone()));
                    continue;
                }
                assert_eq!(value(&request, "Idempotency-Key").as_deref(), Some("key"));
                *stored = None;
                StatusCode::NO_CONTENT
            } else if body == b"too much" {
                reply = r#"{"error":"quota_exceeded"}"#;
                StatusCode::CONFLICT
            } else {
                assert_eq!(request.url(), "/v1/study/heart");
                assert_eq!(value(&request, "Idempotency-Key").as_deref(), Some("key"));
                assert_eq!(value(&request, "X-Lesson-Title").as_deref(), Some("Tim"));
                assert_eq!(value(&request, "If-Match"), etag);
                assert_eq!(value(&request, "If-None-Match").is_some(), etag.is_none());
                let revision = stored.as_ref().map_or(1, |(revision, ..)| revision + 1);
                let hash = value(&request, "X-Content-SHA256").unwrap();
                *stored = Some((revision, hash, body));
                headers.push(("ETag", format!("\"{revision}\"")));
                StatusCode::OK
            };
            let mut response = Response::from_string(reply).with_status_code(status.as_u16());
            for (name, value) in headers {
                response.add_header(Header::from_bytes(name, value).unwrap());
            }
            let _ = request.respond(response);
        }
    });
    (address, stored)
}

#[test]
fn finds_and_replaces_the_cloud_copy() {
    let (address, stored) = serve();
    let (center, data) = center(&address, "good");
    let find = || block_on(center.find_study("heart"));
    let upload = |bytes: &[u8], sha256, replaces: Option<&str>| {
        block_on(center.upload_study("heart", bytes.to_vec(), sha256, "Tim", replaces, "key"))
    };
    let copy = |etag: &str, sha256: &str| {
        Ok(Some(StudyCopy {
            etag: etag.into(),
            sha256: sha256.into(),
        }))
    };
    assert_eq!(find(), Ok(None));
    assert_eq!(upload(b"first", "a1", None), Ok("\"1\"".into()));
    assert_eq!(find(), copy("\"1\"", "a1"));
    assert_eq!(upload(b"second", "a2", Some("\"1\"")), Ok("\"2\"".into()));
    assert_eq!(find(), copy("\"2\"", "a2"));
    assert_eq!(
        upload(b"too much", "a3", Some("\"2\"")),
        Err("quota_exceeded".into())
    );
    let page = block_on(center.list_studies(false, "")).unwrap();
    assert_eq!(page["next_cursor"], "");
    assert_eq!(
        block_on(center.download_study("heart", "\"2\"")),
        Ok(b"second".to_vec())
    );
    assert_eq!(
        block_on(center.delete_study("heart", "\"2\"", "key")),
        Ok(())
    );
    assert_eq!(find(), Ok(None));
    let trash = block_on(center.list_studies(true, "")).unwrap();
    assert_eq!(trash["items"][0]["id"], "heart");
    assert_eq!(block_on(center.restore_study("heart")), Ok(()));
    assert_eq!(
        block_on(center.purge_study("heart", "\"2\"")),
        Err("not_found".into())
    );
    assert!(stored.lock().unwrap().is_none());

    center.remember("revoked").unwrap();
    assert_eq!(find(), Err("unauthorized".into()));
    assert!(!data.path().join("session").exists());
    assert_eq!(upload(b"third", "a4", None), Err("unauthorized".into()));
}
