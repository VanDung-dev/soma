use crate::storage::{read_file, write_file};
use reqwest::{Client, Method, RequestBuilder, Response, StatusCode, header, redirect::Policy};
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::{
    fs, io,
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{AppHandle, Manager};

const ADDRESS: &str = "http://127.0.0.1:8080";
const SHARD_TIME: Duration = Duration::from_secs(10 * 60);

pub fn data_folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())
}

pub fn session_token(data: &Path) -> io::Result<Option<String>> {
    match read_file(&data.join("session"), 1024) {
        Ok(bytes) => Ok(String::from_utf8(bytes).ok()),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

pub struct Center {
    client: Client,
    address: String,
    data: PathBuf,
}

impl Center {
    pub fn new(address: &str, data: &Path) -> Result<Self, String> {
        let client = Client::builder()
            .redirect(Policy::none())
            .user_agent("Soma desktop")
            .timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(15))
            .build()
            .map_err(|error| error.to_string())?;
        Ok(Self {
            client,
            address: address.into(),
            data: data.into(),
        })
    }

    pub fn open(app: &AppHandle) -> Result<Self, String> {
        Self::new(ADDRESS, &data_folder(app)?)
    }

    pub fn remember(&self, token: &str) -> Result<(), String> {
        write_file(&self.data.join("session"), token.as_bytes()).map_err(|error| error.to_string())
    }

    fn forget(&self) -> Result<(), String> {
        match fs::remove_file(self.data.join("session")) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error.to_string()),
            _ => Ok(()),
        }
    }

    async fn send(&self, request: RequestBuilder) -> Result<Response, String> {
        request.send().await.map_err(|_| "unavailable".into())
    }

    async fn authorized(&self, request: RequestBuilder) -> Result<Option<Response>, String> {
        let Some(token) = session_token(&self.data).map_err(|error| error.to_string())? else {
            return Ok(None);
        };
        let response = self.send(request.bearer_auth(token)).await?;
        if response.status() == StatusCode::UNAUTHORIZED {
            self.forget()?;
            return Ok(None);
        }
        accepted(response).await.map(Some)
    }

    fn request(&self, method: Method, path: &str) -> RequestBuilder {
        self.client
            .request(method, format!("{}{path}", self.address))
    }

    pub async fn login<T: DeserializeOwned>(&self, path: &str, body: Value) -> Result<T, String> {
        let request = self
            .request(Method::POST, path)
            .header(header::CONTENT_TYPE, "application/json")
            .body(body.to_string());
        json(accepted(self.send(request).await?).await?).await
    }

    pub async fn get<T: DeserializeOwned>(&self, path: &str) -> Result<Option<T>, String> {
        match self.authorized(self.request(Method::GET, path)).await? {
            Some(response) => json(response).await.map(Some),
            None => Ok(None),
        }
    }

    pub async fn sign_out(&self) -> Result<(), String> {
        self.authorized(self.request(Method::POST, "/v1/auth/logout"))
            .await?;
        self.forget()
    }

    pub async fn pack_key(&self, release: &str) -> Result<Vec<u8>, String> {
        let request = self.request(Method::POST, &format!("/v1/packs/{release}/key"));
        let response = self.authorized(request).await?.ok_or("unauthorized")?;
        let key = response.bytes().await.map_err(|_| "unavailable")?;
        Ok(key.to_vec())
    }

    pub async fn shard(&self, release: &str, index: usize) -> Result<Response, String> {
        let request = self
            .request(Method::GET, &format!("/v1/packs/{release}/shards/{index}"))
            .timeout(SHARD_TIME);
        Ok(self.authorized(request).await?.ok_or("unauthorized")?)
    }
}

async fn json<T: DeserializeOwned>(response: Response) -> Result<T, String> {
    let bytes = response.bytes().await.map_err(|_| "unavailable")?;
    serde_json::from_slice(&bytes).map_err(|_| "unavailable".into())
}

async fn accepted(response: Response) -> Result<Response, String> {
    if response.status().is_success() {
        return Ok(response);
    }
    let reply: Value = json(response).await?;
    Err(reply["error"].as_str().unwrap_or("unavailable").into())
}
