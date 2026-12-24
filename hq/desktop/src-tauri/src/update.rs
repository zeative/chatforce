//! New versions of the app, and of the program it runs on this computer (program.rs), which comes far more often and is
//! only a megabyte. (The page of another environment needs none of this: it always comes from there.)
//!
//! The app looks for both when it starts and then every hour, and downloads in the background. Nothing waits for that:
//! opening the app is never slower because there is something new.
//!
//! A new program takes over when no agent is at work. Until then the page shows its Update button, and the next start is
//! the new one either way. The app itself needs the button or a start. Where it can replace its own files (macOS,
//! AppImage) that has already happened by then; on Windows the installer runs when you press the button or quit, and when
//! neither happened, at the next start.

use std::{
    fs,
    path::PathBuf,
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use serde_json::json;
use tauri::{AppHandle, Manager, utils::config::BundleType, utils::platform::bundle_type};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::{
    START,
    environments::{Environments, LOCAL},
    go,
    local::{Local, State, note},
    program, tell,
};

/// Opening your environment comes first.
const SOON: Duration = Duration::from_secs(5);
const MINUTE: Duration = Duration::from_secs(60);
const HOUR: Duration = Duration::from_secs(60 * 60);

enum Ready {
    /// The new files are in place; a restart runs them.
    Restart,
    /// Downloaded and checked; installing it ends the app.
    Install(Box<Update>, Vec<u8>),
}

#[derive(Default)]
pub struct Updates {
    ready: Mutex<Option<(String, Ready)>>,
    // One check at a time: the hourly one and "Check for updates" can meet.
    busy: tokio::sync::Mutex<()>,
    /// Whether somebody waits for the agents to be done already.
    waiting: AtomicBool,
}

impl Updates {
    fn version(&self) -> Option<String> {
        self.ready.lock().unwrap().as_ref().map(|(version, _)| version.clone())
    }
}

/// Can the app swap its own files while it runs?
fn in_place() -> bool {
    match bundle_type() {
        Some(BundleType::AppImage) => true,
        Some(BundleType::App) => !out_of_place(),
        _ => false,
    }
}

/// macOS runs an app straight from the disk image, or from a hidden read-only copy of one that was never moved out of
/// Downloads. Neither can be replaced.
fn out_of_place() -> bool {
    cfg!(target_os = "macos")
        && std::env::current_exe().is_ok_and(|exe| {
            let exe = exe.to_string_lossy();
            exe.starts_with("/Volumes/") || exe.contains("/AppTranslocation/")
        })
}

/// What is ready to take over, the way people read it: a version of the app, or a build of the program.
pub fn ready(app: &AppHandle) -> Option<String> {
    app.state::<Updates>().version().or_else(|| newer_program(app).map(|build| format!("build {build}")))
}

fn newer_program(app: &AppHandle) -> Option<u64> {
    match app.state::<Local>().now() {
        State::Ready(run) if !cfg!(debug_assertions) => program::waits(app, run.build),
        _ => None,
    }
}

/// Looks for a newer app and a newer program and gets them ready. `Ok(None)`: these are the newest.
pub async fn look(app: &AppHandle, progress: impl FnMut(f64) + Send) -> Result<Option<String>, String> {
    let updates = app.state::<Updates>();
    let _one = updates.busy.lock().await;
    // A computer that is only used to look at another one doesn't need it.
    if app.state::<Environments>().local_on()
        && !cfg!(debug_assertions)
        && let Err(e) = program::fetch(app).await
    {
        note(&format!("no newer program: {e}"));
    }
    if newer_program(app).is_some() {
        when_idle(app);
    }
    let went = fetch(app, progress).await;
    match ready(app) {
        Some(version) => Ok(Some(version)),
        None => went,
    }
}

/// Lets a newer program take over as soon as no agent is at work.
fn when_idle(app: &AppHandle) {
    if app.state::<Updates>().waiting.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        while newer_program(&app).is_some() {
            if let State::Ready(run) = app.state::<Local>().now()
                && run.is_idle().await
            {
                // The page loads itself again when nothing you were doing would be lost (public/desktop.js).
                take_over(&app, false).await;
                break;
            }
            tokio::time::sleep(Duration::from_secs(20)).await;
        }
        app.state::<Updates>().waiting.store(false, Ordering::SeqCst);
    });
}

/// Starts this computer's Chatforce again, with the newest program.
async fn take_over(app: &AppHandle, reload: bool) {
    let local = app.state::<Local>();
    local.stop(app).await;
    local.start(app);
    let went = local.settled().await;
    tell(app, "chatforce:update", json!(ready(app)));
    if app.state::<Environments>().shown().is_none_or(|(id, _)| id != LOCAL) {
        return;
    }
    match (went, app.get_webview_window("main")) {
        (Ok(_), Some(w)) if reload => drop(w.reload()),
        (Ok(_), _) => {}
        (Err(_), _) => go(app, START), // which says why
    }
}

/// Looks for a newer version of the app and gets it ready. `Ok(None)`: this is the newest.
async fn fetch(app: &AppHandle, mut progress: impl FnMut(f64) + Send) -> Result<Option<String>, String> {
    let updates = app.state::<Updates>();
    let found = app.updater_builder().build().map_err(text)?.check().await.map_err(text)?;
    let Some(mut update) = found else { return Ok(updates.version()) };
    let version = update.version.clone();
    if out_of_place() || updates.version().as_ref() == Some(&version) {
        return Ok(Some(version));
    }
    update.timeout = None; // for as long as the download takes
    let mut got = 0;
    let bytes = update
        .download(
            |chunk, total| {
                got += chunk;
                if let Some(total) = total.filter(|t| *t > 0) {
                    progress(got as f64 / total as f64);
                }
            },
            || {},
        )
        .await
        .map_err(text)?;
    let ready = if in_place() {
        tauri::async_runtime::spawn_blocking(move || update.install(bytes)).await.map_err(text)?.map_err(text)?;
        Ready::Restart
    } else {
        keep(app, &version, &bytes);
        Ready::Install(Box::new(update), bytes)
    };
    *updates.ready.lock().unwrap() = Some((version.clone(), ready));
    Ok(Some(version))
}

/// Tells the page how far the download is, in steps of a hundredth.
pub fn progress(app: &AppHandle) -> impl FnMut(f64) + Send + use<> {
    let (app, mut last) = (app.clone(), 0.0);
    move |p| {
        if p - last >= 0.01 {
            last = p;
            tell(&app, "chatforce:progress", json!(p));
        }
    }
}

fn text(e: impl std::fmt::Display) -> String {
    eprintln!("update: {e}");
    e.to_string()
}

/// Where Windows keeps an installer that was downloaded and checked, but hasn't run yet: the computer can be switched off
/// before you quit the app.
fn kept(app: &AppHandle) -> Option<PathBuf> {
    cfg!(windows).then(|| app.path().app_local_data_dir().ok().map(|dir| dir.join("update")))?
}

/// Whether an update goes in before anything else starts.
pub fn waits(app: &AppHandle) -> bool {
    kept(app).is_some_and(|folder| folder.is_dir())
}

fn keep(app: &AppHandle, version: &str, installer: &[u8]) {
    let Some(folder) = kept(app) else { return };
    let new = folder.join("new");
    let kept = fs::create_dir_all(&folder).and_then(|()| fs::write(&new, installer)).and_then(|()| fs::rename(&new, folder.join(version)));
    if let Err(e) = kept {
        text(e);
    }
}

/// Before your environment opens, on Windows: the version that was downloaded last time goes in. On success the app ends
/// here and comes back as the new one.
pub async fn at_start(app: &AppHandle) {
    let Some(folder) = kept(app).filter(|folder| folder.is_dir()) else { return };
    let updater = app.updater_builder().timeout(Duration::from_secs(4)).build();
    let Ok(updater) = updater else { return };
    let found = match updater.check().await {
        Ok(found) => found,
        Err(e) => return drop(text(e)), // there is still tomorrow
    };
    let installer = found.as_ref().and_then(|update| fs::read(folder.join(&update.version)).ok());
    // Gone before it runs: one that doesn't take isn't tried again and again, and an older one is of no use.
    let _ = fs::remove_dir_all(&folder);
    if let (Some(update), Some(installer)) = (found, installer) {
        tell(app, "chatforce:updating", json!(null));
        let _ = update.install(installer).map_err(text);
    }
}

/// Runs what is ready. With a new version of the app it ends here and comes back as that one.
pub async fn apply(app: &AppHandle) -> Result<(), String> {
    let ready = app.state::<Updates>().ready.lock().unwrap().take();
    match ready {
        None => {
            if newer_program(app).is_some() {
                take_over(app, true).await;
            }
            Ok(())
        }
        Some((_, Ready::Restart)) => app.restart(),
        Some((version, Ready::Install(update, bytes))) => {
            // The installer ends the app at once, without a chance to stop anything after that.
            if cfg!(windows) {
                app.state::<Local>().stop(app).await;
                let _ = kept(app).map(fs::remove_dir_all);
            }
            match update.install(&bytes) {
                Ok(()) => app.restart(),
                Err(e) => {
                    *app.state::<Updates>().ready.lock().unwrap() = Some((version, Ready::Install(update, bytes)));
                    if app.state::<Environments>().local_on() {
                        app.state::<Local>().start(app);
                    }
                    Err(text(e))
                }
            }
        }
    }
}

/// Quitting with a downloaded version waiting: let the installer run, and leave the app closed.
pub fn at_quit(app: &AppHandle) {
    if !cfg!(windows) {
        return;
    }
    if let Some((_, Ready::Install(update, bytes))) = app.state::<Updates>().ready.lock().unwrap().take() {
        let _ = kept(app).map(fs::remove_dir_all);
        let _ = update.restart_after_install(false).install(&bytes);
    }
}

pub fn keep_looking(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let mut wait = SOON;
        loop {
            tokio::time::sleep(wait).await;
            let known = ready(&app);
            let went = look(&app, |_| {}).await;
            // A connection that wasn't there yet at the start is there soon.
            wait = if went.is_err() && wait == SOON { MINUTE } else { HOUR };
            if let Ok(Some(version)) = went
                && known.as_ref() != Some(&version)
            {
                tell(&app, "chatforce:update", json!(version));
            }
        }
    });
}
