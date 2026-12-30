use super::*;
use serde_json::json;
use std::{sync::Arc, thread};
use tauri::async_runtime::block_on;
use tiny_http::{Response, Server};

const RELEASE: &str = "pack-a1B2c3";
const SEALED: &[u8] = include_bytes!("../../../../../pack/tests/unit/server.sealed");
const SHARDS: [&[u8]; 2] = [b"first shard", b"second"];

struct Remote {
    verification: &'static str,
    damaged: bool,
    requests: Vec<String>,
}

fn setup(data: &Path) -> (PackStore, Center, Arc<StdMutex<Remote>>) {
    let server = Server::http(("127.0.0.1", 0)).unwrap();
    let address = format!("http://{}", server.server_addr());
    let remote = Arc::new(StdMutex::new(Remote {
        verification: "verified",
        damaged: false,
        requests: Vec::new(),
    }));
    let shared = remote.clone();
    thread::spawn(move || {
        for request in server.incoming_requests() {
            let mut remote = shared.lock().unwrap();
            let path = request.url().strip_prefix("/v1/").unwrap().to_owned();
            let body = match path.strip_prefix("packs/pack-a1B2c3/").unwrap_or(&path) {
                "me" => json!({"verification": {"status": remote.verification}})
                    .to_string()
                    .into_bytes(),
                "packs" => json!({"releases": [{"id": RELEASE, "bytes": 17}]})
                    .to_string()
                    .into_bytes(),
                "manifest" => json!({"shards": SHARDS.iter().enumerate().map(|(index, bytes)| {
                    json!({"index": index, "bytes": bytes.len(), "sha256": format!("{:x}", Sha256::digest(bytes))})
                }).collect::<Vec<_>>()})
                .to_string()
                .into_bytes(),
                "shards/0" => SHARDS[0].to_vec(),
                "shards/1" if remote.damaged => b"broken".to_vec(),
                "shards/1" => SHARDS[1].to_vec(),
                "key" => SEALED.to_vec(),
                other => panic!("unexpected request {other}"),
            };
            remote.requests.push(path);
            let _ = request.respond(Response::from_data(body));
        }
    });
    let center = Center::new(&address, data).unwrap();
    center.remember("TOKEN-ONE").unwrap();
    (PackStore::new(data), center, remote)
}

fn status(store: &PackStore, center: &Center) -> Option<PackStatus> {
    block_on(store.status(center, true)).unwrap()
}

#[test]
fn an_interrupted_download_resumes_and_replaces_the_previous_pack() {
    let data = tempfile::tempdir().unwrap();
    let (store, center, remote) = setup(data.path());
    fs::create_dir_all(store.folder("pack-old")).unwrap();
    fs::create_dir_all(store.folder(".part-pack-older")).unwrap();
    assert!(store.library().unwrap().is_err());

    remote.lock().unwrap().damaged = true;
    let failed = block_on(store.download(&center, RELEASE, |_| {}));
    assert_eq!(failed, Err("invalid_pack".into()));
    assert_eq!(store.installed().unwrap().as_deref(), Some("pack-old"));

    remote.lock().unwrap().damaged = false;
    remote.lock().unwrap().requests.clear();
    let mut progress = Vec::new();
    block_on(store.download(&center, RELEASE, |percent| progress.push(percent))).unwrap();
    assert!(progress.is_sorted() && progress.last() == Some(&100));
    let shards = |path: &&String| path.contains("shards");
    assert_eq!(
        remote
            .lock()
            .unwrap()
            .requests
            .iter()
            .filter(shards)
            .count(),
        1
    );
    assert_eq!(store.folders().unwrap(), [RELEASE]);
    assert_eq!(
        fs::read(store.folder(RELEASE).join("01.bin")).unwrap(),
        SHARDS[1]
    );
    assert!(store.library().unwrap().is_ok());

    assert!(block_on(store.download(&center, "../pack", |_| {})).is_err());
}

#[test]
fn the_key_follows_the_account_and_its_access() {
    let data = tempfile::tempdir().unwrap();
    let (store, center, remote) = setup(data.path());
    let offered = status(&store, &center).unwrap();
    assert!(offered.installed.is_none() && offered.available.unwrap().bytes == 17);
    block_on(store.download(&center, RELEASE, |_| {})).unwrap();

    remote.lock().unwrap().requests.clear();
    let installed = status(&store, &center).unwrap().installed.unwrap();
    assert_eq!(installed.expires_at, Some(2_000_000_000));
    assert_eq!(remote.lock().unwrap().requests, ["me", "packs"]);

    center.remember("TOKEN-TWO").unwrap();
    assert!(store.library().unwrap().is_err());
    assert!(block_on(store.status(&center, true)).is_err());
    assert!(
        remote
            .lock()
            .unwrap()
            .requests
            .iter()
            .any(|path| path.ends_with("/key"))
    );

    center.remember("TOKEN-ONE").unwrap();
    assert!(store.library().unwrap().is_ok());
    remote.lock().unwrap().verification = "revoked";
    assert!(status(&store, &center).is_none());
    assert!(store.library().unwrap().is_err());
    assert!(store.folder(RELEASE).join("00.bin").exists());

    remote.lock().unwrap().verification = "verified";
    assert!(status(&store, &center).is_some());
    assert!(store.library().unwrap().is_ok());
}
