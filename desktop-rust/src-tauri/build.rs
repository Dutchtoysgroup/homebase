fn main() {
    // Eigen commando's in een manifest: dan gelden ze alleen waar capabilities/ ze toestaat (Homebase zelf).
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
        "update_state",
        "notifications_refresh",
        "open_window",
        "login_in_browser",
        "start_drag",
        "toggle_maximize",
    ])))
    .expect("tauri-build");
}
