fn main() {
    // With this list every command needs a permission (capabilities/*.json); without it all windows could call all of them
    const COMMANDS: &[&str] = &[
        "boot",
        "ready",
        "choose",
        "open_recent",
        "forget_recent",
        "set_restore",
        "list_files",
        "show_neighbours",
        "read_text",
        "read_texts",
        "write_text",
        "write_raw",
        "remove",
        "rename",
        "apply",
        "mkdir",
        "watch",
        "opened",
        "open_parent",
        "drop_changes",
        "reveal",
        "open_link",
        "save_as",
        "close_answer",
        "load_prefs",
        "save_prefs",
        "load_keys",
        "save_keys",
    ];
    println!("cargo:rerun-if-changed=messages.json");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS))).expect("tauri.conf.json is valid");
}
