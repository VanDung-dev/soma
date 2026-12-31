use crate::storage::{read_file, write_file};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use reqwest::{
    Client, ClientBuilder, Method, RequestBuilder, Response, StatusCode, header, redirect::Policy,
};
use serde::{Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{
    fs, io,
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{AppHandle, Manager};

const ADDRESS: &str = "http://127.0.0.1:8080";
const TRANSFER_TIME: Duration = Duration::from_secs(10 * 60);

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

#[derive(Debug, PartialEq, Serialize)]
pub struct StudyCopy {
    pub etag: String,
    pub sha256: String,
}

pub struct Center {
    client: Client,
    uploads: Client,
    address: String,
    data: PathBuf,
}

fn device_name() -> String {
    #[cfg(target_os = "macos")]
    let name = std::process::Command::new("/usr/sbin/scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()
        .and_then(|output| String::from_utf8(output.stdout).ok());
    #[cfg(windows)]
    let name = std::env::var("COMPUTERNAME").ok();
    #[cfg(not(any(target_os = "macos", windows)))]
    let name = fs::read_to_string("/etc/hostname").ok();
    name.unwrap_or_default().trim().to_owned()
}

fn builder() -> ClientBuilder {
    Client::builder()
        .redirect(Policy::none())
        .user_agent("Soma desktop")
        .timeout(Duration::from_secs(15))
}

impl Center {
    pub fn new(address: &str, data: &Path) -> Result<Self, String> {
        let client = builder()
            .read_timeout(Duration::from_secs(15))
            .build()
            .map_err(|error| error.to_string())?;
        // reqwest counts the time spent sending the body against read_timeout.
        let uploads = builder()
            .timeout(TRANSFER_TIME)
            .build()
            .map_err(|error| error.to_string())?;
        Ok(Self {
            client,
            uploads,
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

    async fn signed_in(&self, request: RequestBuilder) -> Result<Option<Response>, String> {
        let Some(token) = session_token(&self.data).map_err(|error| error.to_string())? else {
            return Ok(None);
        };
        let response = self.send(request.bearer_auth(token)).await?;
        if response.status() == StatusCode::UNAUTHORIZED {
            self.forget()?;
            return Ok(None);
        }
        Ok(Some(response))
    }

    async fn authorized(&self, request: RequestBuilder) -> Result<Option<Response>, String> {
        match self.signed_in(request).await? {
            Some(response) => accepted(response).await.map(Some),
            None => Ok(None),
        }
    }

    fn request(&self, method: Method, path: &str) -> RequestBuilder {
        self.client
            .request(method, format!("{}{path}", self.address))
    }

    pub async fn login<T: DeserializeOwned>(&self, path: &str, body: Value) -> Result<T, String> {
        let request = self
            .request(Method::POST, path)
            .header(header::CONTENT_TYPE, "application/json")
            .header(
                "X-Device-Name",
                utf8_percent_encode(&device_name(), NON_ALPHANUMERIC).to_string(),
            )
            .body(body.to_string());
        json(accepted(self.send(request).await?).await?).await
    }

    pub async fn get<T: DeserializeOwned>(&self, path: &str) -> Result<Option<T>, String> {
        match self.authorized(self.request(Method::GET, path)).await? {
            Some(response) => json(response).await.map(Some),
            None => Ok(None),
        }
    }

    pub async fn request_verification(&self, school: &str, role: &str) -> Result<(), String> {
        let request = self
            .request(Method::POST, "/v1/verifications")
            .header(header::CONTENT_TYPE, "application/json")
            .body(json!({ "school": school, "role": role }).to_string());
        self.authorized(request).await?.ok_or("unauthorized")?;
        Ok(())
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
            .timeout(TRANSFER_TIME);
        Ok(self.authorized(request).await?.ok_or("unauthorized")?)
    }

    pub async fn find_study(&self, id: &str) -> Result<Option<StudyCopy>, String> {
        let request = self.request(Method::HEAD, &format!("/v1/study/{id}"));
        let response = self.signed_in(request).await?.ok_or("unauthorized")?;
        if response.status() == StatusCode::NOT_FOUND {
            return Ok(None);
        }
        let response = accepted(response).await?;
        Ok(Some(StudyCopy {
            etag: value(&response, "ETag")?,
            sha256: value(&response, "X-Content-SHA256")?,
        }))
    }

    pub async fn list_studies(&self, trashed: bool, cursor: &str) -> Result<Value, String> {
        let list = if trashed { "trash" } else { "study" };
        let page = self.get(&format!("/v1/{list}?cursor={cursor}")).await?;
        page.ok_or_else(|| "unauthorized".into())
    }

    pub async fn download_study(&self, id: &str, etag: &str) -> Result<Vec<u8>, String> {
        let request = self
            .request(Method::GET, &format!("/v1/study/{id}"))
            .header(header::IF_MATCH, etag)
            .timeout(TRANSFER_TIME);
        let response = self.authorized(request).await?.ok_or("unauthorized")?;
        let bytes = response.bytes().await.map_err(|_| "unavailable")?;
        Ok(bytes.to_vec())
    }

    pub async fn delete_study(&self, id: &str, etag: &str, operation: &str) -> Result<(), String> {
        let request = self
            .request(Method::DELETE, &format!("/v1/study/{id}"))
            .header(header::IF_MATCH, etag)
            .header("Idempotency-Key", operation);
        self.authorized(request).await?.ok_or("unauthorized")?;
        Ok(())
    }

    pub async fn restore_study(&self, id: &str) -> Result<(), String> {
        let request = self.request(Method::POST, &format!("/v1/trash/{id}/restore"));
        self.authorized(request).await?.ok_or("unauthorized")?;
        Ok(())
    }

    pub async fn purge_study(&self, id: &str, etag: &str) -> Result<(), String> {
        let request = self
            .request(Method::DELETE, &format!("/v1/trash/{id}"))
            .header(header::IF_MATCH, etag);
        self.authorized(request).await?.ok_or("unauthorized")?;
        Ok(())
    }

    pub async fn upload_study(
        &self,
        id: &str,
        bytes: Vec<u8>,
        sha256: &str,
        title: &str,
        replaces: Option<&str>,
        operation: &str,
    ) -> Result<String, String> {
        let request = self
            .uploads
            .put(format!("{}/v1/study/{id}", self.address))
            .header(header::CONTENT_TYPE, "application/octet-stream")
            .header("Idempotency-Key", operation)
            .header("X-Content-SHA256", sha256)
            .header("X-Lesson-Title", title)
            .body(bytes);
        let request = match replaces {
            Some(etag) => request.header(header::IF_MATCH, etag),
            None => request.header(header::IF_NONE_MATCH, "*"),
        };
        let saved = self.authorized(request).await?.ok_or("unauthorized")?;
        value(&saved, "ETag")
    }
}

fn value(response: &Response, name: &str) -> Result<String, String> {
    let value = response.headers().get(name).ok_or("unavailable")?;
    Ok(value.to_str().map_err(|_| "unavailable")?.to_owned())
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
