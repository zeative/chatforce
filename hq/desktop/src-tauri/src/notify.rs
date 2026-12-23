//! Notifications of the system, and hearing which one was clicked.
//!
//! macOS has its own half: the Tauri plugin still goes through the interface Apple retired, which on macOS 26 shows nothing
//! and takes the number off the Dock icon.

pub use system::{allowed, show, start};

/// Called with the id a notification was shown with.
type Clicked = fn(&tauri::AppHandle, i32);

#[cfg(not(target_os = "macos"))]
mod system {
    use tauri::AppHandle;
    use tauri_plugin_notification::NotificationExt;

    /// Once, from the main thread.
    pub fn start(app: &AppHandle, clicked: super::Clicked) {
        let handle = app.clone();
        let _ = app.notification().on_action(move |action| {
            if let Some(n) = action.notification() {
                clicked(&handle, n.id());
            }
        });
    }

    pub async fn allowed() -> bool {
        true
    }

    pub async fn show(app: AppHandle, id: i32, title: String, body: String) -> Result<(), String> {
        app.notification().builder().id(id).title(title).body(body).show().map_err(|e| e.to_string())
    }
}

#[cfg(target_os = "macos")]
mod system {
    use std::{collections::HashMap, sync::OnceLock};

    use tauri::AppHandle;
    use user_notify::{NotificationBuilder, NotificationManager, NotificationResponseAction, get_notification_manager};

    // Never dropped: macOS keeps calling it for as long as the app runs.
    static CENTER: OnceLock<&'static dyn NotificationManager> = OnceLock::new();

    /// Once, from the main thread.
    pub fn start(app: &AppHandle, clicked: super::Clicked) {
        let center: &'static _ = Box::leak(Box::new(get_notification_manager(app.config().identifier.clone(), None)));
        let handle = app.clone();
        let registered = center.register(
            Box::new(move |response| {
                let id = response.user_info.get("id").and_then(|id| id.parse().ok());
                if let (NotificationResponseAction::Default, Some(id)) = (response.action, id) {
                    clicked(&handle, id);
                }
            }),
            Vec::new(),
        );
        match registered {
            Ok(()) => drop(CENTER.set(&**center)),
            Err(e) => eprintln!("notifications: {e}"),
        }
    }

    /// Whether macOS shows them. The first time, it asks you.
    pub async fn allowed() -> bool {
        match CENTER.get() {
            Some(center) => center.first_time_ask_for_notification_permission().await.unwrap_or_else(|e| {
                eprintln!("notifications: {e}");
                false
            }),
            None => false,
        }
    }

    pub async fn show(_: AppHandle, id: i32, title: String, body: String) -> Result<(), String> {
        let center = CENTER.get().ok_or("Notifications aren't available.")?;
        let notice = NotificationBuilder::new().title(&title).body(&body).set_user_info(HashMap::from([("id".to_string(), id.to_string())]));
        center.send_notification(notice).await.map(drop).map_err(|e| e.to_string())
    }
}
