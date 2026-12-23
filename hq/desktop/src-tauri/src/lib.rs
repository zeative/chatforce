//! Chatforce on the desktop: a window onto your own server.
//!
//! The page comes from your server, so a new version of the web app is in here right away. The app adds what a browser
//! tab can't: a window of its own, notifications while it's closed to the tray or the Dock, and starting with the
//! computer.
//!
//! `ui/index.html` is the start page (connect, or your server can't be reached); `ui/shell.js` runs on every page.

#[cfg(target_os = "linux")]
mod appimage;
mod hq;
mod notify;
mod update;

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::Mutex,
};

use hq::Hq;
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{
    AppHandle, Manager, RunEvent, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
    menu::{MenuBuilder, MenuEvent},
    utils::config::BackgroundThrottlingPolicy,
    webview::{Color, DownloadEvent, NewWindowResponse, PageLoadEvent, PermissionKind, PermissionResponse},
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::StateFlags;
use update::Updates;

const BACKGROUND: Color = Color(0x27, 0x28, 0x2c, 0xff);
const SETUP_GUIDE: &str = "https://github.com/zeative/chatforce#quick-start";
const START: &str = "index.html";

/// Sends the web app's page (or the start page) something that happened in the app, as a DOM event.
pub(crate) fn tell(app: &AppHandle, event: &str, detail: Value) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(format!("window.dispatchEvent(new CustomEvent({}, {{ detail: {detail} }}))", json!(event)));
    }
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// The start page's address differs per system: tauri://localhost or http://tauri.localhost.
struct Start(Mutex<Option<Url>>);

/// The start page. It opens your server by itself, unless `change` says you want to type another address.
fn go_start(app: &AppHandle, change: bool) {
    let page = app.state::<Start>().0.lock().unwrap().clone();
    if let (Some(w), Some(mut page)) = (app.get_webview_window("main"), page) {
        page.set_query(change.then_some("change"));
        let _ = w.navigate(page);
        show(app);
    }
}

fn open_outside(app: &AppHandle, url: &Url) {
    if !matches!(url.scheme(), "https" | "http" | "mailto") {
        return;
    }
    #[cfg(target_os = "linux")]
    if appimage::open(url.as_str()) {
        return;
    }
    let _ = app.opener().open_url(url.as_str(), None::<&str>);
}

// ---------- the start page ----------

#[derive(Serialize)]
struct Boot {
    hq: Option<String>,
    open: bool,
}

/// First thing on every start: a newer version of the app goes in, then your server opens if it answers.
#[tauri::command]
async fn boot(app: AppHandle, hq: State<'_, Hq>, first: bool) -> Result<Boot, String> {
    let saved = hq.saved().hq;
    // Asked meanwhile, so looking for an update doesn't make the start any longer.
    let answer = saved.clone().map(|hq| tauri::async_runtime::spawn(async move { hq::find(&hq).await }));
    if first {
        update::at_start(&app).await;
    }
    let (Some(saved), Some(answer)) = (saved, answer) else { return Ok(Boot { hq: None, open: false }) };
    let name = hq::label(&saved);
    match answer.await.map_err(|e| e.to_string())? {
        Ok(home) => {
            open_hq(&app, &hq, home)?;
            Ok(Boot { hq: Some(name), open: true })
        }
        Err(_) => Ok(Boot { hq: Some(name), open: false }),
    }
}

#[tauri::command]
async fn connect(app: AppHandle, hq: State<'_, Hq>, address: String) -> Result<(), String> {
    let mut why = String::new();
    for try_ in hq::candidates(&address)? {
        match hq::find(&try_).await {
            Ok(home) => return open_hq(&app, &hq, home),
            Err(e) => why = e,
        }
    }
    Err(why)
}

fn open_hq(app: &AppHandle, hq: &Hq, home: Url) -> Result<(), String> {
    hq.save(app, |s| s.hq = Some(home.clone()));
    hq.grant(app, &home);
    let w = app.get_webview_window("main").ok_or("The window is gone.")?;
    w.navigate(home).map_err(|e| e.to_string())
}

/// "Set up a server" on the start page, for whoever has the app but no server yet.
#[tauri::command]
fn open_link(app: AppHandle) {
    open_outside(&app, &SETUP_GUIDE.parse().expect("an address"));
}

// ---------- what the server's page can use (ui/shell.js) ----------

#[derive(Serialize)]
struct About {
    version: String,
    hq: Option<String>,
    autostart: bool,
    update: Option<String>,
}

#[tauri::command]
fn about(app: AppHandle, hq: State<'_, Hq>, updates: State<'_, Updates>) -> About {
    About {
        version: app.package_info().version.to_string(),
        hq: hq.saved().hq.as_ref().map(hq::label),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        update: updates.version(),
    }
}

#[tauri::command]
fn autostart(app: AppHandle, on: bool) -> Result<(), String> {
    let login = app.autolaunch();
    if on { login.enable() } else { login.disable() }.map_err(|e| e.to_string())
}

#[tauri::command]
fn badge(window: Window, count: i64) {
    let _ = window.set_badge_count((count > 0).then_some(count));
}

#[tauri::command]
fn change_hq(app: AppHandle) {
    go_start(&app, true);
}

/// The version that is ready to run, or nothing when this is the newest.
#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    update::fetch(&app, None, update::progress(&app)).await
}

#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    update::apply(&app)
}

#[tauri::command]
async fn allow_notifications() -> bool {
    notify::allowed().await
}

#[tauri::command]
async fn show_notification(app: AppHandle, id: i32, title: String, body: String) -> Result<(), String> {
    notify::show(app, id, title, body).await
}

// ---------- the window ----------

fn open_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let os = std::env::consts::OS;
    let shell = include_str!("../../ui/shell.js").replace("__OS__", &json!(os).to_string());
    let (nav, outside, files) = (app.clone(), app.clone(), app.clone());
    // Where each running download goes; macOS doesn't say it again when it's done.
    let saving = Mutex::new(HashMap::<String, PathBuf>::new());

    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(START.into()))
        .title("Chatforce")
        .inner_size(1280.0, 820.0)
        .min_inner_size(960.0, 560.0)
        .center()
        .prevent_overflow()
        .background_color(BACKGROUND)
        .theme(Some(tauri::Theme::Dark))
        // New messages still come in while the window is closed or covered.
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        // On macOS the menu does this, so its shortcuts show up there.
        .zoom_hotkeys_enabled(cfg!(not(target_os = "macos")))
        // Files dropped on the window go to the web app's page, not to the app.
        .disable_drag_drop_handler()
        .initialization_script(shell)
        .on_navigation(move |url| {
            let own = url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost") || url.as_str() == "about:blank";
            if own || matches!(url.scheme(), "blob" | "data") || nav.state::<Hq>().owns(url) {
                return true;
            }
            open_outside(&nav, url);
            false
        })
        .on_new_window(move |url, _| {
            if outside.state::<Hq>().owns(&url) {
                open_side_window(outside.clone(), url);
            } else {
                open_outside(&outside, &url);
            }
            NewWindowResponse::Deny
        })
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Finished {
                tell_window(window.app_handle());
            }
        })
        // Dictating is the only thing the web app asks the browser for.
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Microphone => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .on_download(move |_, event| {
            match event {
                DownloadEvent::Requested { url, destination } => {
                    // Not every Linux home has a Downloads folder; without one the file would land wherever the app was
                    // started.
                    if files.path().download_dir().is_err()
                        && let (Ok(home), Some(name)) = (files.path().home_dir(), destination.file_name())
                    {
                        *destination = unused(home.join("Downloads"), Path::new(name));
                    }
                    saving.lock().unwrap().insert(url.to_string(), destination.clone());
                }
                DownloadEvent::Finished { url, path, success } => {
                    let to = saving.lock().unwrap().remove(url.as_str());
                    let name = path.or(to).and_then(|p| Some(p.file_name()?.to_string_lossy().into_owned()));
                    tell(&files, "chatforce:download", json!({ "name": name, "ok": success }));
                }
                _ => {}
            }
            true
        });

    // The web app's own title bar is the window's title bar: on macOS with the system's three buttons over it,
    // elsewhere with the buttons ui/shell.js draws.
    #[cfg(target_os = "macos")]
    let window = window
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(12.0, 16.0));
    #[cfg(not(target_os = "macos"))]
    let window = window.decorations(false);

    let window = window.build()?;
    #[cfg(windows)]
    taskbar_icon(&window);
    Ok(window)
}

/// The window comes with its small icon only, and Windows can then show a blank one in the taskbar.
#[cfg(windows)]
fn taskbar_icon(window: &WebviewWindow) {
    use windows_sys::Win32::{
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::{ICON_BIG, IMAGE_ICON, LR_SHARED, LoadImageW, SendMessageW, WM_SETICON},
    };
    let Ok(hwnd) = window.hwnd() else { return };
    let resource = tauri::utils::platform::WINDOWS_APP_ICON_RESOURCE_ID as usize as *const u16;
    // SAFETY: the icon is this program's own resource and is shared, so nobody has to free it; the window was just made.
    unsafe {
        let icon = LoadImageW(GetModuleHandleW(std::ptr::null()), resource, IMAGE_ICON, 64, 64, LR_SHARED);
        if !icon.is_null() {
            SendMessageW(hwnd.0, WM_SETICON, ICON_BIG as usize, icon as isize);
        }
    }
}

/// "report.pdf", or "report (2).pdf" when that is taken.
fn unused(folder: PathBuf, name: &Path) -> PathBuf {
    let _ = std::fs::create_dir_all(&folder);
    let stem = name.file_stem().unwrap_or_default().to_string_lossy();
    let end = name.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    std::iter::once(folder.join(name))
        .chain((2..).map(|n| folder.join(format!("{stem} ({n}){end}"))))
        .find(|path| !path.exists())
        .unwrap()
}

/// Whether the window is maximized or full screen, for the buttons ui/shell.js draws and the space the web app's title
/// bar leaves.
fn tell_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let state = json!({ "maximized": w.is_maximized().unwrap_or(false), "fullscreen": w.is_fullscreen().unwrap_or(false) });
        tell(app, "chatforce:window", state);
    }
}

/// A page of the web app in a window of its own: a picture at full size, or a channel next to the one you're in.
fn open_side_window(app: AppHandle, url: Url) {
    tauri::async_runtime::spawn(async move {
        let label = (1..).map(|n| format!("side-{n}")).find(|l| app.get_webview_window(l).is_none()).unwrap();
        let (nav, title) = (app.clone(), app.package_info().name.clone());
        let _ = WebviewWindowBuilder::new(&app, label, WebviewUrl::External(url))
            .title(title)
            .inner_size(1000.0, 720.0)
            .background_color(BACKGROUND)
            .theme(Some(tauri::Theme::Dark))
            .on_navigation(move |url| {
                let ok = url.as_str() == "about:blank" || nav.state::<Hq>().owns(url);
                if !ok {
                    open_outside(&nav, url);
                }
                ok
            })
            .build();
    });
}

// ---------- menus ----------

/// The menu bar on macOS. Edit has to be there, or Cmd+C and Cmd+V do nothing.
#[cfg(target_os = "macos")]
fn menu_bar(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::{MenuItemBuilder, SubmenuBuilder};
    let item = |id: &str, text: &str, keys: Option<&str>| {
        let item = MenuItemBuilder::with_id(id, text);
        if let Some(keys) = keys { item.accelerator(keys) } else { item }.build(app)
    };
    let menu = MenuBuilder::new(app)
        .item(
            &SubmenuBuilder::new(app, "Chatforce")
                .about(None)
                .item(&item("check", "Check for Updates…", None)?)
                .separator()
                .item(&item("change", "Change Server…", None)?)
                .item(&item("browser", "Open in Browser", None)?)
                .separator()
                .services()
                .separator()
                .hide()
                .hide_others()
                .show_all()
                .separator()
                .quit()
                .build()?,
        )
        .item(&SubmenuBuilder::new(app, "Edit").undo().redo().separator().cut().copy().paste().select_all().build()?)
        .item(
            &SubmenuBuilder::new(app, "View")
                .item(&item("reload", "Reload", Some("Cmd+R"))?)
                .separator()
                .item(&item("zoom-reset", "Actual Size", Some("Cmd+0"))?)
                .item(&item("zoom-in", "Zoom In", Some("Cmd+="))?)
                .item(&item("zoom-out", "Zoom Out", Some("Cmd+-"))?)
                .separator()
                .fullscreen()
                .build()?,
        )
        .item(&SubmenuBuilder::new(app, "Window").minimize().maximize().separator().close_window().build()?)
        .build()?;
    app.set_menu(menu)?;
    Ok(())
}

/// The icon next to the clock on Windows and Linux.
#[cfg(not(target_os = "macos"))]
fn tray(app: &AppHandle) -> tauri::Result<()> {
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    let menu = MenuBuilder::new(app)
        .text("open", "Open Chatforce")
        .separator()
        .text("reload", "Reload")
        .text("browser", "Open in browser")
        .text("change", "Change Server…")
        .text("check", "Check for updates")
        .separator()
        .text("quit", "Quit")
        .build()?;
    let mut tray = TrayIconBuilder::with_id("main").tooltip("Chatforce").menu(&menu).show_menu_on_left_click(false);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.on_tray_icon_event(|tray, event| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
            show(tray.app_handle());
        }
    })
    .build(app)?;
    Ok(())
}

/// Loads the web app's page again where you are, or goes to the start page when it can't be reached.
fn reload(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let hq = app.state::<Hq>();
        if let (Some(w), Some(saved)) = (app.get_webview_window("main"), hq.saved().hq)
            && w.url().is_ok_and(|page| hq.owns(&page))
            && hq::find(&saved).await.is_ok()
        {
            let _ = w.reload();
        } else {
            go_start(&app, false);
        }
    });
}

struct Zoom(Mutex<f64>);

fn on_menu(app: &AppHandle, event: MenuEvent) {
    let zoom = |change: fn(f64) -> f64| {
        let state = app.state::<Zoom>();
        let mut now = state.0.lock().unwrap();
        *now = change(*now).clamp(0.5, 2.0);
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.set_zoom(*now);
        }
    };
    match event.id().as_ref() {
        "open" => show(app),
        "quit" => app.exit(0),
        "change" => go_start(app, true),
        "reload" => reload(app.clone()),
        "browser" => {
            if let Some(hq) = app.state::<Hq>().saved().hq {
                open_outside(app, &hq);
            }
        }
        "check" => {
            show(app);
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                match update::fetch(&app, None, |_| {}).await {
                    Ok(Some(version)) => tell(&app, "chatforce:update", json!(version)),
                    Ok(None) => tell(&app, "chatforce:latest", json!(app.package_info().version.to_string())),
                    Err(e) => tell(&app, "chatforce:latest", json!({ "error": e })),
                }
            });
        }
        "zoom-in" => zoom(|z| z + 0.1),
        "zoom-out" => zoom(|z| z - 0.1),
        "zoom-reset" => zoom(|_| 1.0),
        _ => {}
    }
}

// ---------- running ----------

fn on_window(window: &Window, event: &WindowEvent) {
    if window.label() != "main" {
        return;
    }
    let app = window.app_handle();
    match event {
        // Closing keeps the app around for notifications: in the Dock on macOS, next to the clock on Windows. Many Linux
        // desktops have no such place, so there closing is quitting.
        WindowEvent::CloseRequested { api, .. } if cfg!(any(target_os = "macos", windows)) => {
            api.prevent_close();
            if window.is_fullscreen().unwrap_or(false) {
                let _ = window.set_fullscreen(false);
                let window = window.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(900)).await;
                    let _ = window.hide();
                });
            } else {
                let _ = window.hide();
            }
        }
        WindowEvent::CloseRequested { .. } => app.exit(0),
        WindowEvent::Resized(_) => tell_window(app),
        _ => {}
    }
}

pub fn run() {
    // This plugin first, so a second start ends before it does anything.
    let app = tauri::Builder::default().plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)));
    #[cfg(not(target_os = "macos"))]
    let app = app.plugin(tauri_plugin_notification::init());
    let app = app
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN)
                .with_filter(|label| label == "main")
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Links go through on_new_window and on_navigation; the plugin's own click handler would only get in their way.
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            boot,
            connect,
            open_link,
            about,
            autostart,
            badge,
            change_hq,
            check_update,
            install_update,
            allow_notifications,
            show_notification
        ])
        .on_menu_event(on_menu)
        .on_window_event(on_window)
        .setup(|app| {
            let app = app.handle();
            app.manage(Hq::load(app));
            app.manage(Updates::default());
            app.manage(Zoom(Mutex::new(1.0)));
            app.manage(Start(Mutex::new(None)));
            #[cfg(target_os = "macos")]
            menu_bar(app)?;
            #[cfg(not(target_os = "macos"))]
            if let Err(e) = tray(app) {
                eprintln!("no tray icon: {e}");
            }
            let window = open_window(app)?;
            *app.state::<Start>().0.lock().unwrap() = window.url().ok();
            // A click on a notification opens what it was about.
            notify::start(app, |app, id| {
                show(app);
                tell(app, "chatforce:notice", json!(id));
            });
            update::keep_looking(app.clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Chatforce couldn't start");

    app.run(|app, event| match event {
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show(app),
        RunEvent::Exit => {
            update::at_quit(app);
            #[cfg(target_os = "linux")]
            appimage::leave();
        }
        _ => {}
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_download_never_replaces_a_file() {
        let folder = std::env::temp_dir().join(format!("chatforce-{}", std::process::id()));
        let first = unused(folder.clone(), Path::new("Q4 report.pdf"));
        assert_eq!(first, folder.join("Q4 report.pdf"));
        std::fs::write(&first, "").unwrap();
        assert_eq!(unused(folder.clone(), Path::new("Q4 report.pdf")), folder.join("Q4 report (2).pdf"));
        std::fs::remove_dir_all(folder).unwrap();
    }
}
