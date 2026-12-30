use super::client::{Center, data_folder, session_token};
use crate::{
    cancellation::unless_cancelled,
    storage::{read_file, write_file},
};
use pack::{Library, Sealed, unseal};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex as StdMutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{
    AppHandle, State,
    async_runtime::{Mutex, Sender, channel},
    ipc::Channel,
};

const KEY: &str = "soma.sealed";
const KEY_LIMIT: usize = 80 * 1024;
const MAX_SHARDS: usize = 100;
const RENEW_BEFORE: u64 = 6 * 24 * 60 * 60;

#[derive(Default)]
pub struct PackDownload {
    busy: Mutex<()>,
    cancel: StdMutex<Option<Sender<()>>>,
}

#[derive(Deserialize, Serialize)]
pub struct Release {
    id: String,
    bytes: u64,
}

#[derive(Deserialize)]
struct Releases {
    releases: Vec<Release>,
}

#[derive(Deserialize)]
struct Shard {
    index: usize,
    bytes: u64,
    sha256: String,
}

#[derive(Deserialize)]
struct Manifest {
    shards: Vec<Shard>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    id: String,
    expires_at: Option<u64>,
}

#[derive(Serialize)]
pub struct PackStatus {
    available: Option<Release>,
    installed: Option<Installed>,
}

fn valid_id(id: &str) -> bool {
    id.len() <= 128
        && id.starts_with(|first: char| first.is_ascii_alphanumeric())
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(u64::MAX, |elapsed| elapsed.as_secs())
}

fn disk_error(error: io::Error) -> String {
    match error.kind() {
        io::ErrorKind::StorageFull => "storage_full".into(),
        _ => error.to_string(),
    }
}

pub struct PackStore {
    data: PathBuf,
}

impl PackStore {
    pub fn new(data: &Path) -> Self {
        Self { data: data.into() }
    }

    fn folder(&self, name: &str) -> PathBuf {
        self.data.join("packs").join(name)
    }

    fn folders(&self) -> io::Result<Vec<String>> {
        let entries = match fs::read_dir(self.data.join("packs")) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            entries => entries?,
        };
        let mut names = Vec::new();
        for entry in entries {
            let entry = entry?;
            if entry.file_type()?.is_dir() {
                names.extend(entry.file_name().into_string());
            }
        }
        Ok(names)
    }

    fn installed(&self) -> io::Result<Option<String>> {
        Ok(self.folders()?.into_iter().find(|name| valid_id(name)))
    }

    fn remove_except(&self, part: &str, remove: impl Fn(&str) -> bool) -> io::Result<()> {
        for name in self.folders()? {
            if name != part && remove(&name) {
                fs::remove_dir_all(self.folder(&name))?;
            }
        }
        Ok(())
    }

    fn unseal(&self, release: &str) -> Result<Sealed, String> {
        let folder = self.folder(release);
        let sealed = read_file(&folder.join(KEY), KEY_LIMIT).map_err(|error| error.to_string())?;
        let token = session_token(&self.data)
            .map_err(|error| error.to_string())?
            .ok_or("unauthorized")?;
        unseal(&folder, &sealed, &token, release, now()).map_err(|error| error.to_string())
    }

    pub fn library(&self) -> Option<Result<Library, String>> {
        let release = self.installed().ok()??;
        Some(self.unseal(&release).map(|sealed| sealed.library))
    }

    fn lock(&self) -> io::Result<()> {
        let Some(release) = self.installed()? else {
            return Ok(());
        };
        match fs::remove_file(self.folder(&release).join(KEY)) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    }

    async fn renew(&self, center: &Center, release: &str) -> Result<Option<u64>, String> {
        let current = self.unseal(release).ok().map(|sealed| sealed.expires_at);
        if current.is_some_and(|expires| expires > now() + RENEW_BEFORE) {
            return Ok(current);
        }
        match center.pack_key(release).await {
            Ok(key) => {
                write_file(&self.folder(release).join(KEY), &key).map_err(disk_error)?;
                self.unseal(release).map(|sealed| Some(sealed.expires_at))
            }
            Err(error) if error == "not_found" => Ok(current),
            Err(error) => Err(error),
        }
    }

    async fn status(&self, center: &Center, renew: bool) -> Result<Option<PackStatus>, String> {
        let Some(account) = center.get::<Value>("/v1/me").await? else {
            return Ok(None);
        };
        if account["verification"]["status"] != "verified" {
            self.lock().map_err(disk_error)?;
            return Ok(None);
        }
        let Some(offered) = center.get::<Releases>("/v1/packs").await? else {
            return Ok(None);
        };
        let installed = match self.installed().map_err(disk_error)? {
            Some(id) => Some(Installed {
                expires_at: if renew {
                    self.renew(center, &id).await?
                } else {
                    self.unseal(&id).ok().map(|sealed| sealed.expires_at)
                },
                id,
            }),
            None => None,
        };
        Ok(Some(PackStatus {
            available: offered
                .releases
                .into_iter()
                .next()
                .filter(|release| valid_id(&release.id)),
            installed,
        }))
    }

    async fn download(
        &self,
        center: &Center,
        release: &str,
        mut report: impl FnMut(u8),
    ) -> Result<(), String> {
        if !valid_id(release) {
            return Err("not_found".into());
        }
        let manifest: Manifest = center
            .get(&format!("/v1/packs/{release}/manifest"))
            .await?
            .ok_or("unauthorized")?;
        let shards = manifest.shards;
        if shards.is_empty()
            || shards.len() > MAX_SHARDS
            || shards
                .iter()
                .enumerate()
                .any(|(index, shard)| shard.index != index)
        {
            return Err("invalid_pack".into());
        }
        let total = shards.iter().map(|shard| shard.bytes).sum::<u64>().max(1);
        let name = format!(".part-{release}");
        self.remove_except(&name, |name| name.starts_with(".part-"))
            .map_err(disk_error)?;
        let part = self.folder(&name);
        fs::create_dir_all(&part).map_err(disk_error)?;
        let mut done = 0;
        for shard in &shards {
            let path = part.join(format!("{:02}.bin", shard.index));
            if !matches(&path, shard) {
                fetch(center, release, shard, &path, |received| {
                    report(((done + received) * 100 / total) as u8);
                })
                .await?;
            }
            done += shard.bytes;
            report((done * 100 / total) as u8);
        }
        let key = center.pack_key(release).await?;
        write_file(&part.join(KEY), &key).map_err(disk_error)?;
        self.remove_except(&name, valid_id).map_err(disk_error)?;
        fs::rename(&part, self.folder(release)).map_err(disk_error)?;
        self.unseal(release)?;
        Ok(())
    }
}

fn matches(path: &Path, shard: &Shard) -> bool {
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let mut hash = Sha256::new();
    file.metadata().is_ok_and(|data| data.len() == shard.bytes)
        && io::copy(&mut file, &mut hash).is_ok()
        && format!("{:x}", hash.finalize()) == shard.sha256
}

async fn fetch(
    center: &Center,
    release: &str,
    shard: &Shard,
    path: &Path,
    mut report: impl FnMut(u64),
) -> Result<(), String> {
    let mut response = center.shard(release, shard.index).await?;
    let folder = path.parent().expect("A shard has a parent folder");
    let mut file = tempfile::NamedTempFile::new_in(folder).map_err(disk_error)?;
    let mut hash = Sha256::new();
    let mut received = 0;
    while let Some(chunk) = response.chunk().await.map_err(|_| "unavailable")? {
        received += chunk.len() as u64;
        if received > shard.bytes {
            return Err("invalid_pack".into());
        }
        hash.update(&chunk);
        file.write_all(&chunk).map_err(disk_error)?;
        report(received);
    }
    if received != shard.bytes || format!("{:x}", hash.finalize()) != shard.sha256 {
        return Err("invalid_pack".into());
    }
    file.persist(path)
        .map_err(|error| disk_error(error.error))?;
    Ok(())
}

#[tauri::command]
pub async fn check_pack(
    app: AppHandle,
    state: State<'_, PackDownload>,
) -> Result<Option<PackStatus>, String> {
    let idle = state.busy.try_lock();
    PackStore::new(&data_folder(&app)?)
        .status(&Center::open(&app)?, idle.is_ok())
        .await
}

#[tauri::command]
pub async fn download_pack(
    app: AppHandle,
    state: State<'_, PackDownload>,
    release: String,
    on_progress: Channel<u8>,
) -> Result<bool, String> {
    let _busy = state.busy.lock().await;
    let (cancel, cancelled) = channel(1);
    *state.cancel.lock().map_err(|error| error.to_string())? = Some(cancel);
    let store = PackStore::new(&data_folder(&app)?);
    let center = Center::open(&app)?;
    let mut last = None;
    let download = store.download(&center, &release, |percent| {
        if last != Some(percent) {
            last = Some(percent);
            let _ = on_progress.send(percent);
        }
    });
    match unless_cancelled(download, cancelled).await {
        Some(result) => result.map(|()| true),
        None => Ok(false),
    }
}

#[tauri::command]
pub fn cancel_pack_download(state: State<'_, PackDownload>) -> Result<(), String> {
    drop(
        state
            .cancel
            .lock()
            .map_err(|error| error.to_string())?
            .take(),
    );
    Ok(())
}

#[cfg(test)]
#[path = "packs_tests.rs"]
mod tests;
