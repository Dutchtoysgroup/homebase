// Geen console-venster op Windows in de release-build.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    homebase_rust_lib::run()
}
