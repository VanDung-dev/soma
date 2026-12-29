use crate::{
    settings,
    update_releases::{
        Availability, Candidate, MANIFEST, availability, latest_release, localized_notes,
    },
};
use reqwest::{Client, Url};
use serde::Serialize;
use serde_json::Value;
use std::{
    future::{Future, poll_fn},
    pin::pin,
    sync::{
        Arc, Mutex as StdMutex,
        atomic::{AtomicBool, Ordering},
    },
    task::Poll,
    time::Duration,
};
use tauri::{
    AppHandle, State,
    async_runtime::{Mutex, Receiver, Sender, channel},
    ipc::Channel,
    utils::config::Config,
};
use tauri_plugin_updater::{Update, UpdaterExt};

const REPOSITORY: &str = "VanDung-dev/soma";
const PAGE_SIZE: usize = 100;

struct PendingUpdate {
    update: Update,
    bytes: Option<Arc<Vec<u8>>>,
}

#[derive(Default)]
pub struct UpdateState {
    pending: Mutex<Option<PendingUpdate>>,
    download: StdMutex<Option<Sender<()>>>,
    startup_checked: AtomicBool,
}

impl UpdateState {
    fn should_check_on_startup(&self, enabled: bool) -> bool {
        !self.startup_checked.swap(true, Ordering::Relaxed) && enabled
    }
}

async fn unless_cancelled<T>(
    work: impl Future<Output = T>,
    mut cancelled: Receiver<()>,
) -> Option<T> {
    let mut work = pin!(work);
    poll_fn(|context| {
        if cancelled.poll_recv(context).is_ready() {
            Poll::Ready(None)
        } else {
            work.as_mut().poll(context).map(Some)
        }
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSettings {
    current_version: String,
    supported: bool,
    #[serde(flatten)]
    preferences: settings::UpdatePreferences,
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum UpdateResult {
    NoRelease,
    Current,
    Ahead {
        version: String,
    },
    Available {
        version: String,
        notes: Option<String>,
    },
}

pub fn supported(config: &Config) -> bool {
    cfg!(any(
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "windows", target_arch = "x86_64")
    )) && config
        .plugins
        .0
        .get("updater")
        .and_then(|config| config.get("pubkey"))
        .and_then(Value::as_str)
        .is_some_and(|key| !key.trim().is_empty())
}

async fn find_release(
    include_prerelease: bool,
    require_manifest: bool,
) -> Result<Option<Candidate>, String> {
    let client = Client::builder()
        .https_only(true)
        .user_agent("Soma desktop updater")
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|error| error.to_string())?;
    let mut latest: Option<Candidate> = None;
    for page in 1.. {
        let url = format!(
            "https://api.github.com/repos/{REPOSITORY}/releases?per_page={PAGE_SIZE}&page={page}"
        );
        let bytes = client
            .get(url)
            .send()
            .await
            .and_then(reqwest::Response::error_for_status)
            .map_err(|error| error.to_string())?
            .bytes()
            .await
            .map_err(|error| error.to_string())?;
        let releases: Vec<Value> =
            serde_json::from_slice(&bytes).map_err(|error| error.to_string())?;
        if let Some(candidate) = latest_release(&releases, include_prerelease, require_manifest)
            .map_err(|error| error.to_string())?
            && latest
                .as_ref()
                .is_none_or(|latest| candidate.version.cmp_precedence(&latest.version).is_gt())
        {
            latest = Some(candidate);
        }
        if releases.len() < PAGE_SIZE {
            break;
        }
    }
    Ok(latest)
}

#[tauri::command]
pub async fn get_update_settings(app: AppHandle) -> Result<UpdateSettings, String> {
    Ok(UpdateSettings {
        current_version: app.package_info().version.to_string(),
        supported: supported(app.config()),
        preferences: settings::update_preferences(&app, None, None)?,
    })
}

#[tauri::command]
pub async fn set_update_preferences(
    app: AppHandle,
    state: State<'_, UpdateState>,
    include_prerelease: Option<bool>,
    check_on_startup: Option<bool>,
) -> Result<settings::UpdatePreferences, String> {
    let pending = include_prerelease
        .map(|_| state.pending.try_lock())
        .transpose()
        .map_err(|error| error.to_string())?;
    let preferences = settings::update_preferences(&app, include_prerelease, check_on_startup)?;
    if let Some(mut pending) = pending {
        *pending = None;
    }
    Ok(preferences)
}

#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    state: State<'_, UpdateState>,
    on_startup: bool,
    language: String,
) -> Result<Option<UpdateResult>, String> {
    let mut pending = state
        .pending
        .try_lock()
        .map_err(|error| error.to_string())?;
    let preferences = settings::update_preferences(&app, None, None)?;
    if on_startup && !state.should_check_on_startup(preferences.check_on_startup) {
        return Ok(None);
    }
    *pending = None;
    let can_install = supported(app.config());
    let current = &app.package_info().version;
    let candidate = find_release(preferences.include_prerelease, can_install).await?;
    let Some(candidate) = candidate else {
        return Ok(Some(UpdateResult::NoRelease));
    };
    match availability(current, &candidate.version) {
        Availability::Current => return Ok(Some(UpdateResult::Current)),
        Availability::Ahead => {
            return Ok(Some(UpdateResult::Ahead {
                version: candidate.version.to_string(),
            }));
        }
        Availability::Available => {}
    }
    let result = UpdateResult::Available {
        version: candidate.version.to_string(),
        notes: localized_notes(candidate.notes.as_deref(), &language),
    };
    if !can_install {
        return Ok(Some(result));
    }
    let url = Url::parse(&format!(
        "https://github.com/{REPOSITORY}/releases/download/{}/{MANIFEST}",
        candidate.tag
    ))
    .map_err(|error| error.to_string())?;
    let expected = candidate.version;
    let mut update = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|error| error.to_string())?
        .timeout(Duration::from_secs(30))
        .version_comparator(move |current, release| {
            release.version == expected && release.version.cmp_precedence(&current).is_gt()
        })
        .build()
        .map_err(|error| error.to_string())?
        .check()
        .await
        .map_err(|error| error.to_string())?
        .ok_or("The update manifest does not match the selected release")?;
    update.timeout = Some(Duration::from_secs(900));
    *pending = Some(PendingUpdate {
        update,
        bytes: None,
    });
    Ok(Some(result))
}

#[tauri::command]
pub async fn download_update(
    state: State<'_, UpdateState>,
    version: String,
    on_progress: Channel<u8>,
) -> Result<bool, String> {
    let mut pending = state
        .pending
        .try_lock()
        .map_err(|error| error.to_string())?;
    let pending = pending
        .as_mut()
        .filter(|pending| pending.update.version == version)
        .ok_or("Check for updates again")?;
    if pending.bytes.is_some() {
        return Ok(true);
    }
    let (cancel, cancelled) = channel(1);
    *state.download.lock().map_err(|error| error.to_string())? = Some(cancel);
    let mut received = 0;
    let mut last_percent = 0;
    let download = pending.update.download(
        |chunk_size, total| {
            received += chunk_size as u64;
            if let Some(total) = total.filter(|total| *total > 0) {
                let percent = (received.saturating_mul(100) / total).min(100) as u8;
                if percent != last_percent {
                    last_percent = percent;
                    let _ = on_progress.send(percent);
                }
            }
        },
        || {},
    );
    let Some(bytes) = unless_cancelled(download, cancelled).await else {
        return Ok(false);
    };
    pending.bytes = Some(Arc::new(bytes.map_err(|error| error.to_string())?));
    Ok(true)
}

#[tauri::command]
pub async fn cancel_update(state: State<'_, UpdateState>) -> Result<(), String> {
    drop(
        state
            .download
            .lock()
            .map_err(|error| error.to_string())?
            .take(),
    );
    if let Some(pending) = state.pending.lock().await.as_mut() {
        pending.bytes = None;
    }
    Ok(())
}

#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    state: State<'_, UpdateState>,
    version: String,
) -> Result<(), String> {
    let pending = state
        .pending
        .try_lock()
        .map_err(|error| error.to_string())?;
    let pending = pending
        .as_ref()
        .filter(|pending| pending.update.version == version)
        .ok_or("Check for updates again")?;
    let bytes = pending.bytes.clone().ok_or("Download the update first")?;
    let update = pending.update.clone();
    tauri::async_runtime::spawn_blocking(move || update.install(bytes.as_slice()))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())?;
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::{UpdateState, supported, unless_cancelled};
    use serde_json::json;
    use std::future::{pending, ready};
    use tauri::{
        async_runtime::{block_on, channel},
        utils::config::Config,
    };

    #[test]
    fn dropping_the_cancel_handle_stops_a_download() {
        block_on(async {
            let (cancel, cancelled) = channel(1);
            assert_eq!(unless_cancelled(ready(7), cancelled).await, Some(7));
            drop(cancel);

            let (cancel, cancelled) = channel(1);
            drop(cancel);
            assert_eq!(unless_cancelled(pending::<u8>(), cancelled).await, None);
        });
    }

    #[test]
    fn startup_check_runs_at_most_once_per_launch_if_enabled() {
        let state = UpdateState::default();
        assert!(state.should_check_on_startup(true));
        assert!(!state.should_check_on_startup(true));

        let next_launch = UpdateState::default();
        assert!(!next_launch.should_check_on_startup(false));
        assert!(!next_launch.should_check_on_startup(true));
    }

    #[test]
    fn updater_requires_a_configured_release_key() {
        let mut config: Config = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert!(!supported(&config));

        config.plugins.0.insert(
            "updater".into(),
            json!({ "pubkey": "release-key", "requireSignedVersion": true }),
        );
        assert_eq!(
            supported(&config),
            cfg!(any(
                all(target_os = "macos", target_arch = "aarch64"),
                all(target_os = "windows", target_arch = "x86_64")
            ))
        );
    }
}
