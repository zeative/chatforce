//! New versions of the app itself. (The page needs none of this: it always comes from your server.)
//!
//! Starting the app checks first and, when there is one, installs it before your server opens. While the app runs it
//! looks again after a minute and then every hour, downloads in the background and lets the page show its Update
//! button. Where the app can replace its own files (macOS, AppImage) that has then already happened, and the next start
//! is the new version either way; on Windows the installer runs when you press the button or quit.

use std::{sync::Mutex, time::Duration};

use serde_json::json;
use tauri::{AppHandle, Manager, utils::config::BundleType, utils::platform::bundle_type};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::{hq::Hq, tell};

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
}

impl Updates {
    pub fn version(&self) -> Option<String> {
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

/// Looks for a newer version and gets it ready. `Ok(None)`: this is the newest.
pub async fn fetch(app: &AppHandle, wait: Option<Duration>, mut progress: impl FnMut(f64) + Send) -> Result<Option<String>, String> {
    let updates = app.state::<Updates>();
    let _one = updates.busy.lock().await;
    let mut updater = app.updater_builder();
    if let Some(wait) = wait {
        updater = updater.timeout(wait);
    }
    let found = updater.build().map_err(text)?.check().await.map_err(text)?;
    let Some(mut update) = found else { return Ok(updates.version()) };
    let version = update.version.clone();
    if out_of_place() || updates.version().as_ref() == Some(&version) {
        return Ok(Some(version));
    }
    update.timeout = None; // `wait` was for asking, not for downloading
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

/// Before your server opens: a new version goes in right away. Returns when there is nothing to do or it didn't work.
pub async fn at_start(app: &AppHandle) {
    // Packages from a Linux package manager ask for the administrator's password. That can wait until you want it.
    if cfg!(debug_assertions) || matches!(bundle_type(), None | Some(BundleType::Deb | BundleType::Rpm)) || out_of_place() {
        return;
    }
    let hq = app.state::<Hq>();
    let updater = app.updater_builder().timeout(Duration::from_secs(4)).build();
    let Ok(updater) = updater else { return };
    let version = match updater.check().await {
        Ok(Some(update)) => update.version,
        Ok(None) => return,
        Err(e) => {
            text(e);
            return;
        }
    };
    if hq.saved().tried.as_ref() == Some(&version) {
        return;
    }
    hq.save(app, |s| s.tried = Some(version));
    tell(app, "chatforce:progress", json!(0));
    let went = fetch(app, Some(Duration::from_secs(10)), progress(app)).await;
    if matches!(went, Ok(Some(_))) {
        let _ = apply(app);
    }
}

/// Runs the version that is ready. On success the app ends here and comes back as the new one.
pub fn apply(app: &AppHandle) -> Result<(), String> {
    let ready = app.state::<Updates>().ready.lock().unwrap().take();
    match ready {
        None => Ok(()),
        Some((_, Ready::Restart)) => app.restart(),
        Some((version, Ready::Install(update, bytes))) => match update.install(&bytes) {
            Ok(()) => app.restart(),
            Err(e) => {
                *app.state::<Updates>().ready.lock().unwrap() = Some((version, Ready::Install(update, bytes)));
                Err(text(e))
            }
        },
    }
}

/// Quitting with a downloaded version waiting: let the installer run, and leave the app closed.
pub fn at_quit(app: &AppHandle) {
    if !cfg!(windows) {
        return;
    }
    if let Some((_, Ready::Install(update, bytes))) = app.state::<Updates>().ready.lock().unwrap().take() {
        let _ = update.restart_after_install(false).install(&bytes);
    }
}

pub fn keep_looking(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        // Soon after the start for a connection that was too slow for the check there, and for the deb and rpm.
        let mut wait = MINUTE;
        loop {
            tokio::time::sleep(wait).await;
            wait = HOUR;
            let known = app.state::<Updates>().version();
            if let Ok(Some(version)) = fetch(&app, None, |_| {}).await
                && known.as_ref() != Some(&version)
            {
                tell(&app, "chatforce:update", json!(version));
            }
        }
    });
}
