use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, BufReader},
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
};

use content::model_archive;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, path::BaseDirectory};

use crate::storage;

static MODEL_CATALOG: LazyLock<Result<catalog::Catalog, catalog::CatalogError>> =
    LazyLock::new(catalog::Catalog::bundled);
static MODEL_RECOVERY: Mutex<()> = Mutex::new(());
const CHECKSUMS_FILE: &str = "checksums.json";

#[derive(Deserialize, Serialize)]
struct ModelFile {
    bytes: u64,
    sha256: String,
}

#[tauri::command]
pub async fn expanded_model_member_path(
    app: AppHandle,
    path: String,
    member: String,
) -> Result<PathBuf, String> {
    if !path.ends_with(".tar.br") || !model_archive::is_member_name(&member) {
        return Err("Unknown model archive member".into());
    }
    let catalog = MODEL_CATALOG.as_ref().map_err(|error| error.to_string())?;
    let model = catalog
        .targets
        .iter()
        .filter_map(|target| target.model.as_ref())
        .find(|model| model.path == path && !model.sha256.is_empty())
        .ok_or("Unknown bundled model archive")?;
    let source = if tauri::is_dev() {
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../public")
            .join(&path)
    } else {
        app.path()
            .resolve(&path, BaseDirectory::Resource)
            .map_err(|error| error.to_string())?
    };
    let output = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?
        .join("models")
        .join(&model.sha256);
    let decoded = tauri::async_runtime::spawn_blocking(move || {
        ensure_member(&source, &output, &member).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())??;
    app.asset_protocol_scope()
        .allow_file(&decoded)
        .map_err(|error| error.to_string())?;
    Ok(decoded)
}

fn file_checksum(path: &Path) -> io::Result<String> {
    let mut hash = Sha256::new();
    io::copy(&mut File::open(path)?, &mut hash)?;
    Ok(format!("{:x}", hash.finalize()))
}

fn model_files_valid(output: &Path, member: &str) -> bool {
    let Ok(raw) = storage::read_file(&output.join(CHECKSUMS_FILE), 16 * 1024) else {
        return false;
    };
    let Ok(files) = serde_json::from_slice::<BTreeMap<String, ModelFile>>(&raw) else {
        return false;
    };
    let Some(requested) = files.get(member) else {
        return false;
    };
    files.len() == model_archive::MEMBER_COUNT
        && files.iter().all(|(name, file)| {
            model_archive::is_member_name(name)
                && output
                    .join(name)
                    .symlink_metadata()
                    .is_ok_and(|meta| meta.is_file() && meta.len() == file.bytes && file.bytes > 0)
        })
        && file_checksum(&output.join(member)).is_ok_and(|actual| actual == requested.sha256)
}

fn ensure_member(source: &Path, output: &Path, member: &str) -> io::Result<PathBuf> {
    let requested = output.join(member);
    if model_files_valid(output, member) {
        return Ok(requested);
    }
    let _guard = MODEL_RECOVERY
        .lock()
        .map_err(|error| io::Error::other(error.to_string()))?;
    if model_files_valid(output, member) {
        return Ok(requested);
    }
    let parent = output
        .parent()
        .ok_or_else(|| io::Error::other("Missing model cache directory"))?;
    fs::create_dir_all(parent)?;
    let stage = tempfile::tempdir_in(parent)?;
    let mut files = BTreeMap::new();
    model_archive::unpack(BufReader::new(File::open(source)?), |name, bytes| {
        let path = stage.path().join(name);
        let mut file = File::create(&path)?;
        let bytes = io::copy(bytes, &mut file)?;
        file.sync_all()?;
        files.insert(
            name.to_owned(),
            ModelFile {
                bytes,
                sha256: file_checksum(&path)?,
            },
        );
        Ok(())
    })?;
    if !files.contains_key(member) {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            "Model archive member is missing",
        ));
    }
    let checksums = serde_json::to_vec(&files).map_err(io::Error::other)?;
    storage::write_file(&stage.path().join(CHECKSUMS_FILE), &checksums)?;
    if fs::rename(stage.path(), output).is_err() {
        fs::create_dir_all(output)?;
        for name in files.keys() {
            fs::rename(stage.path().join(name), output.join(name))?;
        }
        fs::rename(
            stage.path().join(CHECKSUMS_FILE),
            output.join(CHECKSUMS_FILE),
        )?;
    }
    Ok(requested)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn source_archive() -> PathBuf {
        let catalog: serde_json::Value =
            serde_json::from_str(include_str!("../../../../content/catalog.json")).unwrap();
        let archive = catalog["targets"]
            .as_array()
            .unwrap()
            .iter()
            .find_map(|target| target["model"]["path"].as_str())
            .unwrap();
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../public")
            .join(archive)
    }

    #[test]
    fn reuses_members_after_expanding_the_archive_once() {
        let folder = tempfile::tempdir().unwrap();
        let source = source_archive();
        let cached = folder.path().join("models");
        let metadata = ensure_member(&source, &cached, "z-anatomy.json").unwrap();
        assert!(metadata.is_file());
        let geometry = ensure_member(
            &folder.path().join("missing.tar.br"),
            &cached,
            "skeletal-system.glb",
        )
        .unwrap();
        assert_eq!(&fs::read(geometry).unwrap()[..4], b"glTF");
        assert_eq!(
            fs::read_dir(&cached).unwrap().count(),
            model_archive::MEMBER_COUNT + 1
        );
        assert!(!cached.join("ATTRIBUTION.md").exists());
    }

    #[test]
    fn repairs_missing_files_and_same_size_corruption_from_the_archive() {
        let folder = tempfile::tempdir().unwrap();
        let source = source_archive();
        let output = folder.path().join("models");
        let member = "skeletal-system.glb";
        let glb = ensure_member(&source, &output, member).unwrap();
        let expected = file_checksum(&glb).unwrap();

        let mut damaged = fs::OpenOptions::new().write(true).open(&glb).unwrap();
        damaged.write_all(b"broken").unwrap();
        drop(damaged);
        assert_ne!(file_checksum(&glb).unwrap(), expected);
        ensure_member(&source, &output, member).unwrap();
        assert_eq!(file_checksum(&glb).unwrap(), expected);

        fs::remove_file(output.join("z-anatomy.json")).unwrap();
        ensure_member(&source, &output, member).unwrap();
        assert!(model_files_valid(&output, "z-anatomy.json"));
        assert!(source.is_file());
    }
}
