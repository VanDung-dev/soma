use std::path::{Path, PathBuf};

use ::pack::Library;

use crate::center::{data_folder, packs::PackStore};
use tauri::{Manager, WebviewWindow, ipc::Response};

const LOCKED: &str = "Pack is locked";
const ACCESS: &str = "Pack access is required";
const INVALID: &str = "Invalid pack";

type Result<T> = std::result::Result<T, &'static str>;

fn app_root(window: &WebviewWindow) -> Result<PathBuf> {
    if window.label() != "main" {
        return Err(LOCKED);
    }
    match std::env::consts::OS {
        "macos" => window
            .app_handle()
            .path()
            .app_local_data_dir()
            .map_err(|_| LOCKED),
        "windows" => std::env::current_exe()
            .map_err(|_| LOCKED)?
            .parent()
            .map(Path::to_path_buf)
            .ok_or(LOCKED),
        _ => Err(LOCKED),
    }
}

async fn with_library<T: Send + 'static>(
    window: WebviewWindow,
    read: impl FnOnce(Library) -> Result<T> + Send + 'static,
) -> Result<T> {
    let root = app_root(&window)?;
    let store = PackStore::new(&data_folder(window.app_handle()).map_err(|_| LOCKED)?);
    tauri::async_runtime::spawn_blocking(move || {
        let library = match store.library() {
            Some(library) => library.map_err(|_| ACCESS)?,
            None => Library::open(&root.join("pack"), &root.join("keys")).map_err(|_| LOCKED)?,
        };
        read(library)
    })
    .await
    .map_err(|_| INVALID)?
}

#[tauri::command]
pub async fn pack_models(window: WebviewWindow) -> Result<Vec<String>> {
    let downloaded = data_folder(window.app_handle())
        .is_ok_and(|data| PackStore::new(&data).library().is_some());
    if !downloaded && !app_root(&window).is_ok_and(|root| root.join("pack").exists()) {
        return Ok(Vec::new());
    }
    with_library(window, |library| {
        let models = library.available_models().map_err(|_| INVALID)?;
        if !models.iter().any(|name| name == "male") || !models.iter().any(|name| name == "female")
        {
            return Err(INVALID);
        }
        Ok(models)
    })
    .await
}

#[tauri::command]
pub async fn read_plastic_model(window: WebviewWindow, model: String) -> Result<Response> {
    with_library(window, move |library| {
        let info = library.model_info(&model).map_err(|_| INVALID)?;
        serde_json::to_vec(&info)
            .map(Response::new)
            .map_err(|_| INVALID)
    })
    .await
}

#[tauri::command]
pub async fn read_plastic_preview(window: WebviewWindow, model: String) -> Result<Response> {
    with_library(window, move |library| {
        let bytes = library
            .preview(&model)
            .map_err(|_| INVALID)?
            .ok_or(INVALID)?;
        Ok(Response::new(bytes))
    })
    .await
}

#[tauri::command]
pub async fn read_plastic_system(
    window: WebviewWindow,
    model: String,
    system: String,
) -> Result<Response> {
    with_library(window, move |library| {
        library
            .system_bytes(&model, &system)
            .map(Response::new)
            .map_err(|_| INVALID)
    })
    .await
}
