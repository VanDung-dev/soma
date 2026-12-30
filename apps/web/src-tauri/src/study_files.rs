use crate::storage::{read_file, write_file};
use catalog::lesson::ARCHIVE_LIMIT;
use content::lessons::{Package, study_file_extension};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, VecDeque},
    fs::{self, File},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{
    AppHandle, Manager, State, WebviewWindow,
    ipc::{Channel, InvokeBody, Request, Response},
};

#[derive(Default)]
pub struct StudyFiles(Mutex<Files>);

#[derive(Default)]
struct Files {
    pending: VecDeque<PathBuf>,
    opened: HashMap<String, Document>,
    listener: Option<Channel<()>>,
    next_id: u64,
}

struct Document {
    path: PathBuf,
    digest: Option<[u8; 32]>,
}

#[derive(Serialize)]
pub struct OpenStudyFile {
    id: String,
    name: String,
    progress_id: String,
}

fn message(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn filename(path: &Path) -> Result<String, String> {
    let name = path
        .file_name()
        .ok_or("Missing document filename")?
        .to_string_lossy();
    study_file_extension(&name)?;
    Ok(name.into_owned())
}

fn require_main(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("Only the main window can open Soma study files".into())
    }
}

pub fn enqueue(app: &AppHandle, paths: impl IntoIterator<Item = PathBuf>) {
    let files = app.state::<StudyFiles>();
    let listener = {
        let Ok(mut state) = files.0.lock() else {
            return;
        };
        state.pending.extend(
            paths
                .into_iter()
                .filter(|path| filename(path).is_ok())
                .filter_map(|path| std::path::absolute(path).ok()),
        );
        if state.pending.is_empty() {
            return;
        }
        state.listener.clone()
    };
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
    if let Some(listener) = listener {
        let _ = listener.send(());
    }
}

#[tauri::command]
pub fn listen_for_study_files(
    window: WebviewWindow,
    files: State<'_, StudyFiles>,
    on_open: Channel<()>,
) -> Result<(), String> {
    require_main(&window)?;
    files.0.lock().map_err(message)?.listener = Some(on_open);
    Ok(())
}

#[tauri::command]
pub fn next_study_file(
    window: WebviewWindow,
    files: State<'_, StudyFiles>,
) -> Result<Option<OpenStudyFile>, String> {
    require_main(&window)?;
    let mut state = files.0.lock().map_err(message)?;
    let Some(path) = state.pending.pop_front() else {
        return Ok(None);
    };
    let name = filename(&path)?;
    let progress_id = format!(
        "file-{:x}",
        Sha256::digest(path.as_os_str().as_encoded_bytes())
    );
    state.next_id += 1;
    let id = format!("file-{}", state.next_id);
    state
        .opened
        .insert(id.clone(), Document { path, digest: None });
    Ok(Some(OpenStudyFile {
        id,
        name,
        progress_id,
    }))
}

#[tauri::command]
pub async fn read_study_file(
    window: WebviewWindow,
    app: AppHandle,
    id: String,
) -> Result<Response, String> {
    require_main(&window)?;
    tauri::async_runtime::spawn_blocking(move || {
        let files = app.state::<StudyFiles>();
        let mut state = files.0.lock().map_err(message)?;
        let document = state
            .opened
            .get_mut(&id)
            .ok_or("Study file is no longer open")?;
        let bytes = read_file(&document.path, ARCHIVE_LIMIT).map_err(message)?;
        document.digest = Some(Sha256::digest(&bytes).into());
        Ok(Response::new(bytes))
    })
    .await
    .map_err(message)?
}

#[tauri::command]
pub fn close_study_file(
    window: WebviewWindow,
    files: State<'_, StudyFiles>,
    id: String,
) -> Result<(), String> {
    require_main(&window)?;
    files.0.lock().map_err(message)?.opened.remove(&id);
    Ok(())
}

fn replace_document(document: &mut Document, bytes: &[u8], data_dir: &Path) -> Result<(), String> {
    let name = filename(&document.path)?;
    Package::open(&name, bytes)?;
    let expected = document.digest.ok_or("Study file has not been read")?;
    fs::create_dir_all(data_dir).map_err(message)?;
    let lock = File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(data_dir.join(".study-file.lock"))
        .map_err(message)?;
    lock.lock().map_err(message)?;
    let current = read_file(&document.path, ARCHIVE_LIMIT).map_err(message)?;
    if <[u8; 32]>::from(Sha256::digest(&current)) != expected {
        return Err("The source file changed after it was opened".into());
    }
    File::options()
        .write(true)
        .open(&document.path)
        .map_err(message)?;
    write_file(&document.path, bytes).map_err(message)?;
    document.digest = Some(Sha256::digest(bytes).into());
    Ok(())
}

pub fn archive_bytes(body: &InvokeBody) -> Result<Vec<u8>, String> {
    match body {
        InvokeBody::Raw(bytes) if bytes.len() <= ARCHIVE_LIMIT => Ok(bytes.clone()),
        InvokeBody::Json(value)
            if value
                .as_array()
                .is_some_and(|bytes| bytes.len() <= ARCHIVE_LIMIT) =>
        {
            serde_json::from_value(value.clone()).map_err(message)
        }
        _ => Err("Invalid study archive".into()),
    }
}

#[tauri::command]
pub async fn save_study_file(
    window: WebviewWindow,
    app: AppHandle,
    request: Request<'_>,
) -> Result<(), String> {
    require_main(&window)?;
    let id = request
        .headers()
        .get("soma-study-file")
        .and_then(|value| value.to_str().ok())
        .ok_or("Missing open study file")?
        .to_owned();
    let bytes = archive_bytes(request.body())?;
    tauri::async_runtime::spawn_blocking(move || {
        let files = app.state::<StudyFiles>();
        let mut state = files.0.lock().map_err(message)?;
        let document = state
            .opened
            .get_mut(&id)
            .ok_or("Study file is no longer open")?;
        let data_dir = app.path().app_local_data_dir().map_err(message)?;
        replace_document(document, &bytes, &data_dir)
    })
    .await
    .map_err(message)?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn archive(title: &str) -> Vec<u8> {
        let lesson = json!({"id":"file-test","version":1,"title":{"vi":title,"en":""},
            "summary":{"vi":"","en":""},"modelId":"","steps":[]});
        Package::new(&lesson.to_string()).unwrap().export().unwrap()
    }

    #[test]
    fn saves_in_place_and_preserves_changes_from_another_process() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("My Lesson.somastudy");
        let before = archive("Original");
        fs::write(&path, &before).unwrap();
        let mut document = Document {
            path: path.clone(),
            digest: Some(Sha256::digest(&before).into()),
        };
        for title in ["First save", "Second save"] {
            let edited = archive(title);
            replace_document(&mut document, &edited, dir.path()).unwrap();
            assert_eq!(fs::read(&path).unwrap(), edited);
        }
        let external = archive("Changed elsewhere");
        fs::write(&path, &external).unwrap();
        assert!(replace_document(&mut document, &archive("Would overwrite"), dir.path()).is_err());
        assert_eq!(fs::read(&path).unwrap(), external);
    }
}
