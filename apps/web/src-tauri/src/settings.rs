use crate::storage::{read_file, write_file};
use serde::Serialize;
use serde_json::{Map, Value};
use std::{
    fs::{self, File},
    io,
    path::Path,
};
use tauri::{AppHandle, Manager};

type Settings = Map<String, Value>;
const LIMIT: usize = 64 * 1024;
const UPDATE_PRERELEASE: &str = "updatePrerelease";
const UPDATE_ON_STARTUP: &str = "updateCheckOnStartup";

fn font_pt(value: &Value) -> Option<u16> {
    value
        .as_str()?
        .parse::<u16>()
        .ok()
        .filter(|size| (6..=18).contains(size))
}

fn valid(name: &str, value: &Value) -> bool {
    match name {
        "language" => matches!(value.as_str(), Some("vi" | "en")),
        "theme" => matches!(value.as_str(), Some("auto" | "light" | "dark")),
        "fontSize" => font_pt(value).is_some(),
        "graphics" | "shortcuts" | "pack" => value.is_object(),
        "camera" => value.as_str().is_some_and(|id| id.len() <= 1024),
        UPDATE_PRERELEASE | UPDATE_ON_STARTUP => value.is_boolean(),
        _ => false,
    }
}

fn update_settings(root: &Path, incoming: Settings, replace: bool) -> io::Result<Settings> {
    fs::create_dir_all(root)?;
    let lock = File::options()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(root.join(".settings.lock"))?;
    lock.lock()?;

    let path = root.join("settings.json");
    let (mut settings, mut changed) = match read_file(&path, LIMIT) {
        Ok(bytes) => (serde_json::from_slice::<Settings>(&bytes)?, false),
        Err(error) if error.kind() == io::ErrorKind::NotFound => (Settings::new(), true),
        Err(error) => return Err(error),
    };
    for (name, value) in incoming {
        if valid(&name, &value) && (replace || !settings.contains_key(&name)) {
            changed |= settings.get(&name) != Some(&value);
            settings.insert(name, value);
        }
    }
    if changed {
        let bytes = serde_json::to_vec_pretty(&settings)?;
        if bytes.len() > LIMIT {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Settings exceed the size limit",
            ));
        }
        write_file(&path, &bytes)?;
    }
    Ok(settings)
}

#[tauri::command]
pub async fn load_settings(app: AppHandle, legacy: Settings) -> Result<Settings, String> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    let settings = update_settings(&root, legacy, false).map_err(|error| error.to_string())?;
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    crate::window_minimum::set_font_size(
        &app,
        settings.get("fontSize").and_then(font_pt).unwrap_or(10),
    );
    Ok(settings)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePreferences {
    pub include_prerelease: bool,
    pub check_on_startup: bool,
}

pub fn update_preferences(
    app: &AppHandle,
    include_prerelease: Option<bool>,
    check_on_startup: Option<bool>,
) -> Result<UpdatePreferences, String> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    update_preferences_at(&root, include_prerelease, check_on_startup)
        .map_err(|error| error.to_string())
}

fn update_preferences_at(
    root: &Path,
    include_prerelease: Option<bool>,
    check_on_startup: Option<bool>,
) -> io::Result<UpdatePreferences> {
    let incoming = [
        (UPDATE_PRERELEASE, include_prerelease),
        (UPDATE_ON_STARTUP, check_on_startup),
    ]
    .into_iter()
    .filter_map(|(key, value)| value.map(|value| (key.into(), Value::Bool(value))))
    .collect();
    let settings = update_settings(root, incoming, true)?;
    Ok(UpdatePreferences {
        include_prerelease: settings
            .get(UPDATE_PRERELEASE)
            .and_then(Value::as_bool)
            .unwrap_or(false),
        check_on_startup: settings
            .get(UPDATE_ON_STARTUP)
            .and_then(Value::as_bool)
            .unwrap_or(true),
    })
}

#[tauri::command]
pub async fn save_setting(app: AppHandle, name: String, value: Value) -> Result<(), String> {
    if matches!(name.as_str(), UPDATE_PRERELEASE | UPDATE_ON_STARTUP) || !valid(&name, &value) {
        return Err("Invalid application setting".into());
    }
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|error| error.to_string())?;
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let size = (name == "fontSize").then(|| font_pt(&value)).flatten();
    update_settings(&root, Settings::from_iter([(name, value)]), true)
        .map_err(|error| error.to_string())?;
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    if let Some(size) = size {
        crate::window_minimum::set_font_size(&app, size);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn update_preferences_default_and_persist_independently() -> io::Result<()> {
        let dir = tempfile::tempdir()?;
        let defaults = update_preferences_at(dir.path(), None, None)?;
        assert!(!defaults.include_prerelease);
        assert!(defaults.check_on_startup);

        update_settings(
            dir.path(),
            Settings::from_iter([(UPDATE_PRERELEASE.into(), json!(true))]),
            true,
        )?;
        let saved = update_preferences_at(dir.path(), None, Some(false))?;
        assert!(saved.include_prerelease);
        assert!(!saved.check_on_startup);

        let reopened = update_preferences_at(dir.path(), Some(false), None)?;
        assert!(!reopened.include_prerelease);
        assert!(!reopened.check_on_startup);
        Ok(())
    }

    #[test]
    fn settings_migrate_once_and_update_independently() -> io::Result<()> {
        let dir = tempfile::tempdir()?;
        let legacy = Settings::from_iter([
            ("theme".into(), json!("dark")),
            ("language".into(), json!("en")),
        ]);
        update_settings(dir.path(), legacy.clone(), false)?;
        update_settings(
            dir.path(),
            Settings::from_iter([("theme".into(), json!("light"))]),
            true,
        )?;
        let reopened = update_settings(dir.path(), legacy, false)?;
        assert_eq!(reopened["theme"], "light");
        assert_eq!(reopened["language"], "en");
        assert!(dir.path().join("settings.json").is_file());
        Ok(())
    }
}
