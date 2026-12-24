fn main() {
    // Naming the commands puts them behind permissions: an environment's page only gets the ones environments.rs grants it.
    let commands = tauri_build::AppManifest::new().commands(&[
        // The app's own pages (capabilities/own.json).
        "boot",
        "environments_page",
        "environment",
        "add_environment",
        "save_environment",
        "remove_environment",
        "stop_local",
        "open_link",
        // Everyone's.
        "environments",
        "open_environment",
        "environment_dialog",
        "about",
        "autostart",
        "badge",
        "change_hq",
        "check_update",
        "install_update",
        "allow_notifications",
        "show_notification",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands)).expect("tauri-build");
}
