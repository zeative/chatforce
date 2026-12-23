fn main() {
    // Naming the commands puts them behind permissions: the server's page only gets the ones hq.rs grants it.
    let commands = tauri_build::AppManifest::new().commands(&[
        "boot",
        "connect",
        "open_link",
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
