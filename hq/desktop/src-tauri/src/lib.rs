//! Chatforce on the desktop. It runs Chatforce on this computer (local.rs) and opens straight into its page, without an
//! address or a password. Other environments, such as your company's server, are one click away (environments.rs).
//!
//! Every environment has its own page, so page and server always fit together. The app adds what a browser tab can't: a
//! window of its own, notifications while it's closed to the tray or the Dock, and starting with the computer.
//!
//! The app's own pages are in `ui/`: `index.html` while something opens or can't be reached, `environments.html` with the
//! list, and `dialog.html`, a small window for whatever is typed or confirmed. `ui/shell.js` runs on every page.

mod address;
#[cfg(target_os = "linux")]
mod appimage;
mod environments;
mod local;
mod notify;
mod program;
mod update;
mod user_env;

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
};

use environments::{Environments, LOCAL, Row};
use local::{Local, State as LocalState};
use serde::Serialize;
use serde_json::{Value, json};
use tauri::{
    AppHandle, Manager, RunEvent, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
    menu::{MenuBuilder, MenuEvent, MenuItem, MenuItemBuilder},
    utils::config::BackgroundThrottlingPolicy,
    webview::{Color, DownloadEvent, NewWindowResponse, PageLoadEvent, PermissionKind, PermissionResponse},
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_window_state::StateFlags;
use update::Updates;

const BACKGROUND: Color = Color(0x0f, 0x0f, 0x11, 0xff);
const SETUP_GUIDE: &str = "https://github.com/zeative/chatforce#quick-start";
pub(crate) const START: &str = "index.html";
const LIST: &str = "environments.html";
const DIALOG: &str = "dialog";

/// Sends the page in the window something that happened in the app, as a DOM event.
pub(crate) fn tell(app: &AppHandle, event: &str, detail: Value) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.eval(format!("window.dispatchEvent(new CustomEvent({}, {{ detail: {detail} }}))", json!(event)));
    }
}

pub(crate) fn tell_environments(app: &AppHandle) {
    tell(app, "chatforce:environments", json!(app.state::<Environments>().rows(app)));
}

fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

/// The app's own pages' address differs per system: tauri://localhost or http://tauri.localhost.
struct Start(Mutex<Option<Url>>);

/// Counts what was asked to be opened. Opening takes a while, and only the last thing you asked for may still open.
#[derive(Default)]
struct Turn(AtomicU64);
impl Turn {
    fn next(&self) -> u64 {
        self.0.fetch_add(1, Ordering::SeqCst) + 1
    }
    fn is(&self, turn: u64) -> bool {
        self.0.load(Ordering::SeqCst) == turn
    }
}

/// "Open in browser", which this computer's page can't: it lets in nobody but the app.
struct InBrowser(MenuItem<tauri::Wry>);

fn shows(app: &AppHandle, id: &str, home: Option<&Url>) {
    app.state::<Environments>().show(id, home);
    if let Some(item) = app.try_state::<InBrowser>() {
        let _ = item.0.set_enabled(home.is_some() && id != LOCAL);
    }
}

/// One of the app's own pages in the window. The start page opens the current environment by itself.
pub(crate) fn go(app: &AppHandle, page: &str) {
    let start = app.state::<Start>().0.lock().unwrap().clone();
    if let (Some(w), Some(mut at)) = (app.get_webview_window("main"), start) {
        app.state::<Turn>().next();
        shows(app, "", None);
        at.set_path(page);
        let _ = w.navigate(at);
        show(app);
    }
}

/// The page of an environment. `at` is where to begin, on the same address.
fn enter(app: &AppHandle, id: &str, home: &Url, at: Url) -> Result<(), String> {
    let w = app.get_webview_window("main").ok_or("The window is gone.")?;
    app.state::<Turn>().next();
    app.state::<Environments>().grant(app, home);
    let _ = w.set_badge_count(None); // the number of the one before
    shows(app, id, Some(home));
    w.navigate(at).map_err(|e| e.to_string())
}

/// This computer's page has another address than before: its port was taken. A window that shows the old one follows.
pub(crate) fn local_moved(app: &AppHandle, home: &Url) {
    if app.state::<Environments>().shown().is_some_and(|(id, before)| id == LOCAL && before.origin() != home.origin()) {
        go(app, START);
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

// ---------- opening an environment ----------

#[derive(Serialize, Default)]
struct Boot {
    /// Nothing more to do for the start page: another page is on its way.
    open: bool,
    name: String,
    local: bool,
    /// Why it can't be opened.
    why: String,
    others: bool,
}

/// The start page asks this as soon as it is there, and again for "Try again".
#[tauri::command]
async fn boot(app: AppHandle, environments: State<'_, Environments>, turn: State<'_, Turn>) -> Result<Boot, String> {
    let mine = turn.next();
    static FIRST: std::sync::Once = std::sync::Once::new();
    let mut first = false;
    FIRST.call_once(|| first = true);
    if first {
        update::at_start(&app).await;
        if environments.local_on() {
            app.state::<Local>().start(&app);
        }
    }
    let done = Boot { open: true, ..Boot::default() };
    let Some(current) = environments.current() else {
        go(&app, LIST);
        return Ok(done);
    };
    let went = if current.is_local() {
        let local = app.state::<Local>();
        local.start(&app);
        match local.settled().await {
            Ok(run) => run.enter().await.map(|at| (run.home.clone(), at)),
            Err(why) => Err(why),
        }
    } else {
        let found = address::find(current.url.as_ref().ok_or("It has no address.")?).await;
        environments.saw(&app, &current.id, found.as_ref().ok().map(|(_, meta)| meta));
        found.map(|(home, _)| (home.clone(), home))
    };
    if !turn.is(mine) {
        return Ok(done);
    }
    match went.and_then(|(home, at)| enter(&app, &current.id, &home, at)) {
        Ok(()) => Ok(done),
        Err(why) => Ok(Boot { open: false, name: current.label(), local: current.is_local(), why, others: environments.count() > 1 }),
    }
}

/// Opens one of the list. This computer's page also asks it for itself, when its sign-in has run out.
#[tauri::command]
async fn open_environment(app: AppHandle, environments: State<'_, Environments>, id: String) -> Result<(), String> {
    if !environments.choose(&app, &id) {
        return Err("This environment isn't in the list any more.".into());
    }
    let mine = app.state::<Turn>().next();
    if id == LOCAL {
        let local = app.state::<Local>();
        local.start(&app);
        // Without the start page in between when it runs already.
        if let LocalState::Ready(run) = local.now()
            && let Ok(at) = run.enter().await
        {
            return if app.state::<Turn>().is(mine) { enter(&app, LOCAL, &run.home, at) } else { Ok(()) };
        }
        if !app.state::<Turn>().is(mine) {
            return Ok(());
        }
    }
    go(&app, START);
    Ok(())
}

/// The list as it is known now. What has changed since then follows as an event.
#[tauri::command]
fn environments(app: AppHandle, environments: State<'_, Environments>) -> Vec<Row> {
    let look = app.clone();
    tauri::async_runtime::spawn(async move {
        if look.state::<Environments>().look(&look).await {
            tell_environments(&look);
        }
    });
    environments.rows(&app)
}

/// Asks in a window of the app's own, so the page neither learns an address nor can fill one in.
#[tauri::command]
async fn environment_dialog(app: AppHandle, environments: State<'_, Environments>, id: Option<String>, what: Option<String>) -> Result<(), String> {
    let query = match (id, what.as_deref()) {
        (None, _) => "add".to_string(),
        (Some(id), what) => {
            let known = environments.get(&id).ok_or("This environment isn't in the list any more.")?;
            match what {
                Some("stop") if known.is_local() => "stop".into(),
                Some("remove") if !known.is_local() => format!("remove={}", known.id),
                _ if !known.is_local() => format!("edit={}", known.id),
                _ => return Err("There's nothing to change about this computer.".into()),
            }
        }
    };
    open_dialog(&app, &query).map_err(|e| e.to_string())
}

// ---------- the app's own pages ----------

#[tauri::command]
fn environments_page(app: AppHandle) {
    go(&app, LIST);
}

#[derive(Serialize)]
struct Details {
    name: String,
    address: String,
}

#[tauri::command]
fn environment(environments: State<'_, Environments>, id: String) -> Option<Details> {
    let e = environments.get(&id)?;
    Some(Details { name: e.label(), address: e.url.as_ref().map(address::label).unwrap_or_default() })
}

#[tauri::command]
async fn add_environment(app: AppHandle, environments: State<'_, Environments>, address: String) -> Result<(), String> {
    let mut why = String::new();
    for at in address::candidates(&address)? {
        match address::find(&at).await {
            Ok((home, meta)) => {
                // This computer by its address is still this computer.
                if let LocalState::Ready(run) = app.state::<Local>().now()
                    && run.home.port() == home.port()
                    && matches!(home.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"))
                {
                    return open_environment(app.clone(), environments, LOCAL.into()).await;
                }
                environments.add(&app, home, &meta);
                go(&app, START);
                return Ok(());
            }
            Err(e) => why = e,
        }
    }
    Err(why)
}

#[tauri::command]
fn save_environment(app: AppHandle, environments: State<'_, Environments>, id: String, name: String) {
    environments.rename(&app, &id, &name);
    tell_environments(&app);
}

/// Forgets it and signs out there.
#[tauri::command]
async fn remove_environment(app: AppHandle, environments: State<'_, Environments>, id: String) -> Result<(), String> {
    let Some(url) = environments.get(&id).and_then(|e| e.url) else { return Ok(()) };
    let current = environments.current().is_some_and(|e| e.id == id);
    environments.remove(&app, &id);
    if current {
        // On to the next, or the choice between them.
        go(&app, START);
    }
    tell_environments(&app);
    if let Some(w) = app.get_webview_window("main") {
        let cookies = w.cookies_for_url(url.clone()).unwrap_or_default();
        if !cookies.is_empty() {
            let all = cookies.iter().map(|c| format!("{}={}", c.name(), c.value())).collect::<Vec<_>>().join("; ");
            let origin = url.origin().ascii_serialization();
            if let (Ok(client), Ok(logout)) = (address::client().build(), url.join("/api/logout")) {
                let _ = client.post(logout).header("Origin", origin).header("Cookie", all).send().await;
            }
            for cookie in cookies {
                let _ = w.delete_cookie(cookie);
            }
        }
    }
    Ok(())
}

/// Ends Chatforce on this computer until it is opened again.
#[tauri::command]
async fn stop_local(app: AppHandle, environments: State<'_, Environments>) -> Result<(), String> {
    environments.local_off(&app);
    let shown = environments.shown().is_some_and(|(id, _)| id == LOCAL);
    if shown {
        go(&app, LIST);
    }
    app.state::<Local>().stop(&app).await;
    Ok(())
}

/// "Set up another computer", for whoever wants Chatforce on a server.
#[tauri::command]
fn open_link(app: AppHandle) {
    open_outside(&app, &SETUP_GUIDE.parse().expect("an address"));
}

// ---------- what an environment's page can use (ui/shell.js) ----------

#[derive(Serialize)]
struct About {
    version: String,
    /// The program that runs on this computer.
    build: Option<u64>,
    /// The name of the open environment, under the name the pages of older servers look for.
    hq: Option<String>,
    autostart: bool,
    update: Option<String>,
}

#[tauri::command]
fn about(app: AppHandle, environments: State<'_, Environments>) -> About {
    About {
        version: app.package_info().version.to_string(),
        build: if let LocalState::Ready(run) = app.state::<Local>().now() { Some(run.build) } else { None },
        hq: environments.current().map(|e| e.label()),
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        update: update::ready(&app),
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

/// What the pages of older servers call "Change server".
#[tauri::command]
fn change_hq(app: AppHandle) {
    go(&app, LIST);
}

/// The version that is ready to run, or nothing when this is the newest.
#[tauri::command]
async fn check_update(app: AppHandle) -> Result<Option<String>, String> {
    update::look(&app, update::progress(&app)).await
}

#[tauri::command]
async fn install_update(app: AppHandle) -> Result<(), String> {
    update::apply(&app).await
}

#[tauri::command]
async fn allow_notifications() -> bool {
    notify::allowed().await
}

#[tauri::command]
async fn show_notification(app: AppHandle, notices: State<'_, Notices>, id: i32, title: String, body: String) -> Result<(), String> {
    if let Some((from, _)) = app.state::<Environments>().shown() {
        let mut from_ = notices.0.lock().unwrap();
        if from_.len() > 200 {
            from_.clear();
        }
        from_.insert(id, from);
    }
    notify::show(app, id, title, body).await
}

/// Which environment a notification came from. It can still be there when another one is open.
#[derive(Default)]
struct Notices(Mutex<HashMap<i32, String>>);

/// A click on a notification opens what it was about.
fn on_notice(app: &AppHandle, id: i32) {
    show(app);
    let from = app.state::<Notices>().0.lock().unwrap().remove(&id);
    let open = app.state::<Environments>().shown().map(|(id, _)| id);
    match from {
        Some(from) if open.as_ref() != Some(&from) => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = open_environment(app.clone(), app.state(), from).await;
            });
        }
        _ => tell(app, "chatforce:notice", json!(id)),
    }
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
            if own || matches!(url.scheme(), "blob" | "data") || nav.state::<Environments>().owns(url) {
                return true;
            }
            open_outside(&nav, url);
            false
        })
        .on_new_window(move |url, _| {
            if outside.state::<Environments>().owns(&url) {
                open_side_window(outside.clone(), url);
            } else {
                open_outside(&outside, &url);
            }
            NewWindowResponse::Deny
        })
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Finished {
                tell_window(window.app_handle());
                // Without its query: that can be a ticket.
                let at = page.url();
                local::note(&format!("shows {}://{}{}", at.scheme(), address::label(at), at.path()));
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
        let (nav, title, home) = (app.clone(), app.package_info().name.clone(), url.origin());
        let _ = WebviewWindowBuilder::new(&app, label, WebviewUrl::External(url))
            .title(title)
            .inner_size(1000.0, 720.0)
            .background_color(BACKGROUND)
            .theme(Some(tauri::Theme::Dark))
            .on_navigation(move |url| {
                let ok = url.as_str() == "about:blank" || url.origin() == home;
                if !ok {
                    open_outside(&nav, url);
                }
                ok
            })
            .build();
    });
}

/// Adding, changing or removing an environment: a small window of the app's own over the big one.
fn open_dialog(app: &AppHandle, query: &str) -> tauri::Result<()> {
    if let Some(open) = app.get_webview_window(DIALOG) {
        let _ = open.destroy();
    }
    let Some(main) = app.get_webview_window("main") else { return Ok(()) };
    let asks = query.starts_with("remove") || query == "stop";
    let size = (420.0, if asks { 114.0 } else if query == "add" { 212.0 } else { 288.0 });
    let own = |url: &Url| url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost") || url.as_str() == "about:blank";
    let mut window = WebviewWindowBuilder::new(app, DIALOG, WebviewUrl::App(format!("dialog.html?{query}").into()))
        .title("Chatforce")
        .inner_size(size.0, size.1)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .decorations(false)
        .background_color(BACKGROUND)
        .theme(Some(tauri::Theme::Dark))
        .on_navigation(own)
        .parent(&main)?;
    if let (Ok(at), Ok(around), Ok(scale)) = (main.outer_position(), main.outer_size(), main.scale_factor()) {
        let (at, around) = (at.to_logical::<f64>(scale), around.to_logical::<f64>(scale));
        window = window.position(at.x + (around.width - size.0) / 2.0, at.y + (around.height - size.1) / 2.5);
    }
    window.build()?;
    Ok(())
}

// ---------- menus ----------

fn in_browser(app: &AppHandle, text: &str) -> tauri::Result<MenuItem<tauri::Wry>> {
    let item = MenuItemBuilder::with_id("browser", text).enabled(false).build(app)?;
    app.manage(InBrowser(item.clone()));
    Ok(item)
}

/// The menu bar on macOS. Edit has to be there, or Cmd+C and Cmd+V do nothing.
#[cfg(target_os = "macos")]
fn menu_bar(app: &AppHandle) -> tauri::Result<()> {
    use tauri::menu::SubmenuBuilder;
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
                .item(&item("change", "Environments…", None)?)
                .item(&in_browser(app, "Open in Browser")?)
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
        .item(&in_browser(app, "Open in browser")?)
        .text("change", "Environments…")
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
        let there = match app.state::<Environments>().shown() {
            Some((id, _)) if id == LOCAL => match app.state::<Local>().now() {
                LocalState::Ready(run) => run.is_ours().await,
                _ => false,
            },
            Some((_, home)) => address::find(&home).await.is_ok(),
            None => false,
        };
        match app.get_webview_window("main") {
            Some(w) if there => drop(w.reload()),
            _ => go(&app, START),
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
        "change" => go(app, LIST),
        "reload" => reload(app.clone()),
        "browser" => {
            if let Some((_, home)) = app.state::<Environments>().shown() {
                open_outside(app, &home);
            }
        }
        "check" => {
            show(app);
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                match update::look(&app, |_| {}).await {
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
        // Closing keeps the app around, and with it the agents on this computer: in the Dock on macOS, next to the clock on
        // Windows and Linux. A Linux desktop without such a place gives no way back to it, so there closing is quitting.
        WindowEvent::CloseRequested { api, .. } if has_tray() => {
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

/// The app was started once more while it runs. `chatforce --quit` and `chatforce --update` are for scripts: they do what
/// Quit and the Update button do.
fn asked(app: &AppHandle, words: &[String]) {
    if words.iter().any(|w| w == "--quit") {
        app.exit(0);
    } else if words.iter().any(|w| w == "--update") {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let went = match update::look(&app, |_| {}).await {
                Ok(_) => update::apply(&app).await,
                Err(e) => Err(e),
            };
            if let Err(e) = went {
                local::note(&format!("update: {e}"));
            }
        });
    } else {
        show(app);
    }
}

/// Whether the app's icon can be seen while its window is closed. A Linux desktop says so on the session bus.
fn has_tray() -> bool {
    #[cfg(target_os = "linux")]
    return (|| {
        let bus = zbus::blocking::Connection::session().ok()?;
        let watcher = zbus::blocking::Proxy::new(&bus, "org.kde.StatusNotifierWatcher", "/StatusNotifierWatcher", "org.kde.StatusNotifierWatcher").ok()?;
        watcher.get_property::<bool>("IsStatusNotifierHostRegistered").ok()
    })()
    .unwrap_or(false);
    #[cfg(not(target_os = "linux"))]
    true
}

pub fn run() {
    // This plugin first, so a second start ends before it does anything.
    let app = tauri::Builder::default().plugin(tauri_plugin_single_instance::init(|app, words, _| asked(app, &words)));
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
            environments_page,
            environment,
            add_environment,
            save_environment,
            remove_environment,
            stop_local,
            open_link,
            environments,
            open_environment,
            environment_dialog,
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
            if std::env::args().any(|word| word == "--quit") {
                std::process::exit(0); // there is none to quit
            }
            app.manage(Local::default());
            app.manage(Environments::load(app));
            app.manage(Updates::default());
            app.manage(Turn::default());
            app.manage(Notices::default());
            app.manage(Zoom(Mutex::new(1.0)));
            app.manage(Start(Mutex::new(None)));
            // Before the window: by the time that is there, this has come a long way.
            if app.state::<Environments>().local_on() && !update::waits(app) {
                app.state::<Local>().start(app);
            }
            #[cfg(target_os = "macos")]
            menu_bar(app)?;
            #[cfg(not(target_os = "macos"))]
            if let Err(e) = tray(app) {
                eprintln!("no tray icon: {e}");
            }
            let window = open_window(app)?;
            *app.state::<Start>().0.lock().unwrap() = window.url().ok();
            notify::start(app, on_notice);
            update::keep_looking(app.clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Chatforce couldn't start");

    app.run(|app, event| match event {
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show(app),
        // Quitting looks done at once; what runs on this computer still gets the time to stop well.
        RunEvent::ExitRequested { .. } => {
            for (_, window) in app.webview_windows() {
                let _ = window.hide();
            }
        }
        RunEvent::Exit => {
            tauri::async_runtime::block_on(app.state::<Local>().stop(app));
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
