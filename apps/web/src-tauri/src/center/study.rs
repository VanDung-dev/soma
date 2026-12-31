use super::{
    account::random_text,
    client::{Center, StudyCopy},
};
use crate::study_files::archive_bytes;
use serde_json::Value;
use tauri::{
    AppHandle,
    ipc::{Request, Response},
};

fn operation() -> Result<String, String> {
    Ok(format!("soma-{}", random_text()?))
}

#[tauri::command]
pub async fn find_cloud_lesson(app: AppHandle, id: String) -> Result<Option<StudyCopy>, String> {
    Center::open(&app)?.find_study(&id).await
}

#[tauri::command]
pub async fn list_cloud_lessons(
    app: AppHandle,
    trashed: bool,
    cursor: String,
) -> Result<Value, String> {
    Center::open(&app)?.list_studies(trashed, &cursor).await
}

#[tauri::command]
pub async fn restore_cloud_lesson(app: AppHandle, id: String) -> Result<(), String> {
    Center::open(&app)?.restore_study(&id).await
}

#[tauri::command]
pub async fn purge_cloud_lesson(app: AppHandle, id: String, etag: String) -> Result<(), String> {
    Center::open(&app)?.purge_study(&id, &etag).await
}

#[tauri::command]
pub async fn download_lesson(app: AppHandle, id: String, etag: String) -> Result<Response, String> {
    let bytes = Center::open(&app)?.download_study(&id, &etag).await?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub async fn delete_cloud_lesson(app: AppHandle, id: String, etag: String) -> Result<(), String> {
    Center::open(&app)?
        .delete_study(&id, &etag, &operation()?)
        .await
}

#[tauri::command]
pub async fn upload_lesson(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let header = |name: &str| request.headers().get(name)?.to_str().ok();
    let id = header("soma-lesson-id").ok_or("Missing lesson ID")?;
    let sha256 = header("soma-lesson-sha256").ok_or("Missing lesson hash")?;
    let bytes = archive_bytes(request.body())?;
    Center::open(&app)?
        .upload_study(
            id,
            bytes,
            sha256,
            header("soma-lesson-title").unwrap_or_default(),
            header("soma-lesson-replaces"),
            &operation()?,
        )
        .await
}

#[cfg(test)]
#[path = "study_tests.rs"]
mod tests;
