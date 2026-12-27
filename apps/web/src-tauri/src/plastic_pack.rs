use std::path::{Path, PathBuf};

use plastic_pack::{Library, ModelInfo};
use tauri::{Manager, WebviewWindow, ipc::Response};

const KEY_FINGERPRINT: &str = env!("SOMA_PLASTIC_KEY_FINGERPRINT");
const LOCKED: &str = "Plastic pack is locked";
const INVALID: &str = "Invalid plastic pack";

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
    if KEY_FINGERPRINT.is_empty() {
        return Err(LOCKED);
    }
    let root = app_root(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let library = Library::open(
            &root.join("plastic-pack"),
            &root.join("keys"),
            KEY_FINGERPRINT,
        )
        .map_err(|_| LOCKED)?;
        read(library)
    })
    .await
    .map_err(|_| INVALID)?
}

#[tauri::command]
pub async fn plastic_pack_models(window: WebviewWindow) -> Result<Vec<String>> {
    with_library(window, |library| {
        Ok(library.models().map(str::to_owned).collect())
    })
    .await
}

#[tauri::command]
pub async fn plastic_pack_systems(window: WebviewWindow, model: String) -> Result<Vec<String>> {
    with_library(window, move |library| {
        library.systems(&model).map_err(|_| INVALID)
    })
    .await
}

#[tauri::command]
pub async fn read_plastic_model(window: WebviewWindow, model: String) -> Result<ModelInfo> {
    with_library(window, move |library| {
        library.model_info(&model).map_err(|_| INVALID)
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
