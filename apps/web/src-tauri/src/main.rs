#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod anatomy;
mod cancellation;
mod center;
mod lessons;
mod models;
mod pack;
mod settings;
mod storage;
mod study_files;
mod update_releases;
mod updater;
mod wikipedia;
#[cfg(any(target_os = "macos", target_os = "windows"))]
mod window_minimum;
#[cfg(any(target_os = "windows", test))]
mod windows_size;

use std::sync::Mutex;
use tauri::{AppHandle, Manager, State, WebviewWindow, WindowEvent, ipc::Channel};
#[cfg(target_os = "macos")]
use tauri::{
    Wry,
    menu::{AboutMetadata, Menu, MenuItem, MenuItemKind, PredefinedMenuItem},
};

#[cfg(target_os = "macos")]
const QUIT_MENU_ID: &str = "soma-quit";

#[derive(Default)]
struct ExitRequests(Mutex<Option<Channel<bool>>>);

impl ExitRequests {
    fn request(&self, quit: bool) -> bool {
        let Some(listener) = self.0.lock().ok().and_then(|listener| listener.clone()) else {
            return false;
        };
        if let Err(error) = listener.send(quit) {
            eprintln!("Could not request Soma exit confirmation: {error}");
        }
        true
    }
}

#[tauri::command]
fn listen_for_app_exit(
    window: WebviewWindow,
    on_request: Channel<bool>,
    requests: State<'_, ExitRequests>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window can listen for app exit".into());
    }
    let mut listener = requests
        .inner()
        .0
        .lock()
        .map_err(|error| error.to_string())?;
    *listener = Some(on_request);
    Ok(())
}

#[tauri::command]
fn finish_app_exit(window: WebviewWindow, quit: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("Only the main window can confirm app exit".into());
    }
    if quit {
        window.app_handle().exit(0);
        Ok(())
    } else {
        window.destroy().map_err(|error| error.to_string())
    }
}

#[tauri::command]
fn get_catalog() -> Result<String, String> {
    catalog::catalog_json().map_err(|error| error.to_string())
}

#[tauri::command]
fn open_attribution(app: AppHandle, path: &str) -> Result<(), String> {
    let resource = match path {
        "/home/ATTRIBUTION.md" => "home/ATTRIBUTION.md",
        "/icons/ATTRIBUTION.md" => "icons/ATTRIBUTION.md",
        "/hand-input/ATTRIBUTION.md" => "hand-input/ATTRIBUTION.md",
        "/models/z-anatomy/ATTRIBUTION.md" => "models/z-anatomy/ATTRIBUTION.md",
        "/licenses/LICENSE.txt" => "licenses/LICENSE.txt",
        "/licenses/NOTICE.txt" => "licenses/NOTICE.txt",
        "/licenses/brotli.txt" => "licenses/brotli.txt",
        "/licenses/lesson-content.txt" => "licenses/lesson-content.txt",
        "/licenses/squoosh.txt" => "licenses/squoosh.txt",
        "/licenses/jodit.txt" => "licenses/jodit.txt",
        "/licenses/dompurify.txt" => "licenses/dompurify.txt",
        _ => return Err("Unknown source document".into()),
    };
    let path = app
        .path()
        .resolve(resource, tauri::path::BaseDirectory::Resource)
        .map_err(|error| error.to_string())?;
    if !path.is_file() {
        return Err("Source document is missing".into());
    }
    let editor = match std::env::consts::OS {
        "macos" => "/System/Applications/TextEdit.app",
        "windows" => "notepad.exe",
        _ => return Err("No configured text editor".into()),
    };
    tauri_plugin_opener::open_path(path, Some(editor)).map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
fn traffic_light_position(window: &WebviewWindow) -> Option<(f64, f64)> {
    window
        .config()
        .app
        .windows
        .iter()
        .find(|config| config.label == window.label())
        .and_then(|config| config.traffic_light_position.as_ref())
        .map(|position| (position.x, position.y))
}

#[cfg(target_os = "macos")]
fn keep_traffic_lights_aligned(window: &WebviewWindow) {
    use std::ptr::NonNull;

    use block2::RcBlock;
    use objc2_app_kit::{NSView, NSWindow, NSWindowButton, NSWindowStyleMask};
    use objc2_foundation::NSTimer;

    let Some((x, y)) = traffic_light_position(window) else {
        return;
    };
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    let restore = RcBlock::new(move |timer: NonNull<NSTimer>| {
        let Some(window) = app.get_webview_window(&label) else {
            unsafe { timer.as_ref() }.invalidate();
            return;
        };
        let Ok(native) = window.ns_window() else {
            return;
        };
        let Some(native) = (unsafe { native.cast::<NSWindow>().as_ref() }) else {
            return;
        };
        if !native.isVisible() || native.styleMask().contains(NSWindowStyleMask::FullScreen) {
            return;
        }
        let [Some(close), Some(minimize), Some(zoom)] = [
            NSWindowButton::CloseButton,
            NSWindowButton::MiniaturizeButton,
            NSWindowButton::ZoomButton,
        ]
        .map(|button| native.standardWindowButton(button)) else {
            return;
        };
        if [&close, &minimize, &zoom]
            .iter()
            .any(|button| button.isHiddenOrHasHiddenAncestor() || button.alphaValue() < 1.0)
        {
            return;
        }
        let Some(titlebar) = (unsafe { close.superview().and_then(|view| view.superview()) })
        else {
            return;
        };
        let button = NSView::frame(&close);
        let height = NSView::frame(&titlebar).size.height;
        if ((button.origin.x - x).abs() > 0.5 || (height - button.size.height - y).abs() > 0.5)
            && let Ok(title) = window.title()
        {
            let _ = window.set_title(&title);
        }
    });
    let timer =
        unsafe { NSTimer::scheduledTimerWithTimeInterval_repeats_block(0.25, true, &restore) };
    timer.setTolerance(0.05);
}

#[cfg(target_os = "macos")]
fn macos_menu(app: &AppHandle<Wry>) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::default(app)?;
    if let Some(MenuItemKind::Submenu(soma_menu)) = menu.items()?.first() {
        let bundle = &app.config().bundle;
        let platform = match std::env::consts::ARCH {
            "aarch64" => "Apple Silicon · arm64",
            "x86_64" => "Intel · x86_64",
            arch => arch,
        };
        let about = PredefinedMenuItem::about(
            app,
            None,
            Some(AboutMetadata {
                name: Some(app.package_info().name.clone()),
                version: Some(app.package_info().version.to_string()),
                short_version: Some(format!("macOS · {platform}")),
                copyright: bundle.copyright.clone(),
                ..Default::default()
            }),
        )?;
        soma_menu.remove_at(0)?;
        soma_menu.insert(&about, 0)?;
        let items = soma_menu.items()?;
        if let Some(MenuItemKind::Predefined(quit)) = items.last() {
            let quit =
                MenuItem::with_id(app, QUIT_MENU_ID, quit.text()?, true, Some("CmdOrCtrl+Q"))?;
            soma_menu.remove_at(items.len() - 1)?;
            soma_menu.append(&quit)?;
        }
    }
    Ok(menu)
}

fn main() -> Result<(), tauri::Error> {
    let context = tauri::generate_context!();
    let builder = tauri::Builder::default();
    let builder = if updater::supported(context.config()) {
        builder.plugin(tauri_plugin_updater::Builder::new().build())
    } else {
        builder
    };
    #[cfg(target_os = "macos")]
    let builder = builder.menu(macos_menu).on_menu_event(|app, event| {
        if event.id() == QUIT_MENU_ID && !app.state::<ExitRequests>().request(true) {
            app.exit(0);
        }
    });

    builder
        .manage(ExitRequests::default())
        .manage(center::account::SignIn::default())
        .manage(center::packs::PackDownload::default())
        .manage(study_files::StudyFiles::default())
        .manage(updater::UpdateState::default())
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && window.label() == "main"
                && window.state::<ExitRequests>().request(false)
            {
                api.prevent_close();
            }
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            center::account::load_account,
            center::account::load_logins,
            center::account::sign_in,
            center::account::cancel_sign_in,
            center::account::request_verification,
            center::account::sign_out,
            anatomy::load_anatomy_hidden_ids,
            anatomy::save_anatomy_hidden_ids,
            settings::load_settings,
            settings::save_setting,
            updater::get_update_settings,
            updater::set_update_preferences,
            updater::check_for_update,
            updater::download_update,
            updater::cancel_update,
            updater::install_update,
            get_catalog,
            models::expanded_model_member_path,
            center::study::find_cloud_lesson,
            center::study::list_cloud_lessons,
            center::study::download_lesson,
            center::study::delete_cloud_lesson,
            center::study::restore_cloud_lesson,
            center::study::purge_cloud_lesson,
            center::study::upload_lesson,
            center::packs::check_pack,
            center::packs::download_pack,
            center::packs::cancel_pack_download,
            pack::pack_models,
            pack::read_plastic_model,
            pack::read_plastic_preview,
            pack::read_plastic_system,
            open_attribution,
            listen_for_app_exit,
            finish_app_exit,
            wikipedia::wikipedia_proxy_url,
            lessons::list_saved_lessons,
            lessons::get_saved_lesson,
            lessons::save_lesson,
            lessons::export_lesson_file,
            lessons::remove_lesson,
            lessons::list_lesson_images,
            lessons::get_lesson_image,
            study_files::listen_for_study_files,
            study_files::next_study_file,
            study_files::read_study_file,
            study_files::save_study_file,
            study_files::close_study_file,
        ])
        .setup(|app| {
            app.manage(wikipedia::Proxy::start());
            #[cfg(not(target_os = "macos"))]
            study_files::enqueue(
                app.handle(),
                std::env::args_os().skip(1).map(std::path::PathBuf::from),
            );
            #[cfg(any(target_os = "macos", target_os = "windows"))]
            if let Some(window) = app.get_webview_window("main") {
                window_minimum::configure(&window);
                #[cfg(target_os = "windows")]
                {
                    if let Err(error) = windows_size::configure(&window) {
                        eprintln!("Could not size the Soma window: {error}");
                    }
                    window.show()?;
                }
                #[cfg(target_os = "macos")]
                keep_traffic_lights_aligned(&window);
            }
            Ok(())
        })
        .build(context)?
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                study_files::enqueue(app, urls.iter().filter_map(|url| url.to_file_path().ok()));
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
    Ok(())
}
