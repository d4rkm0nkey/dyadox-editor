//! The native menu. Its entries either act here (files, windows) or run a command of the editor in the window in front.
use crate::messages::text;
use crate::prefs::{Kind, Prefs};
use crate::windows::{self, START, Windows};
use crate::workspace::Workspace;
use std::path::{Path, PathBuf};
use tauri::menu::{AboutMetadataBuilder, Menu, MenuBuilder, MenuEvent, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// Entries that run a command of the editor: id of the command, text, shortcut. The shortcut is only given where the
/// editor has none itself, otherwise the menu would take the key away from it.
const EDITOR: [(&str, &str); 7] = [
    ("app.undo", "menuUndo"),
    ("app.redo", "menuRedo"),
    ("editor.find", "menuFind"),
    ("app.quickOpen", "menuSearch"),
    ("app.toggleTree", "menuSidebar"),
    ("app.settings", "menuSettings"),
    ("app.shortcuts", "menuShortcuts"),
];

const RECENT_IN_MENU: usize = 10;

pub fn set(app: &AppHandle) {
    match build(app) {
        Ok(menu) => {
            if let Err(e) = app.set_menu(menu) {
                eprintln!("dyadox-desktop: menu: {e}");
            }
        }
        Err(e) => eprintln!("dyadox-desktop: menu: {e}"),
    }
}

fn build(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let item = |id: &str, key: &str, accelerator: Option<&str>| {
        let b = MenuItemBuilder::with_id(id, text(key));
        if let Some(a) = accelerator { b.accelerator(a) } else { b }.build(app)
    };
    let command = |id: &str| item(id, EDITOR.iter().find(|(e, _)| *e == id).expect("listed above").1, None);
    let about = AboutMetadataBuilder::new()
        .name(Some("Dyadox"))
        .version(Some(app.package_info().version.to_string()))
        .license(Some("Apache-2.0"))
        .website(Some("https://dyadox.dev"))
        .build();
    let about = PredefinedMenuItem::about(app, Some(&text("menuAbout")), Some(about))?;
    let quit = item("quit", "menuQuit", Some("CmdOrCtrl+Q"))?;

    let mut recent = SubmenuBuilder::new(app, text("menuRecent"));
    let list = app.state::<Prefs>().app().recent;
    for (i, r) in list.iter().take(RECENT_IN_MENU).enumerate() {
        // `&` marks a shortcut letter in a menu and has to be doubled
        recent = recent.item(&MenuItemBuilder::with_id(format!("recent-{i}"), short(&r.path).replace('&', "&&")).build(app)?);
    }
    let recent = recent.enabled(!list.is_empty()).build()?;

    let mut file = SubmenuBuilder::new(app, text("menuFile"))
        .item(&item("new", "menuNew", Some("CmdOrCtrl+N"))?)
        .item(&item("open-file", "menuOpenFile", Some("CmdOrCtrl+O"))?)
        .item(&item("open-folder", "menuOpenFolder", Some("CmdOrCtrl+Shift+O"))?)
        .item(&recent)
        .separator()
        .item(&item("reveal", "menuReveal", None)?)
        .item(&item("start", "menuStart", None)?)
        .separator()
        .item(&item("close", "menuClose", Some("CmdOrCtrl+W"))?);
    if !cfg!(target_os = "macos") {
        file = file.item(&quit);
    }
    let mut edit = SubmenuBuilder::new(app, text("menuEdit")).item(&command("app.undo")?).item(&command("app.redo")?).separator();
    if cfg!(target_os = "macos") {
        // Without these entries ⌘C and ⌘V do nothing on macOS
        edit = edit.cut().copy().paste().select_all().separator();
    }
    let edit = edit.item(&command("editor.find")?).item(&command("app.quickOpen")?).separator().item(&command("app.settings")?).build()?;
    let view = SubmenuBuilder::new(app, text("menuView"))
        .item(&command("app.toggleTree")?)
        .item(&item("fullscreen", "menuFullscreen", Some(if cfg!(target_os = "macos") { "Ctrl+Cmd+F" } else { "F11" }))?)
        .build()?;
    let mut help = SubmenuBuilder::new(app, text("menuHelp")).item(&command("app.shortcuts")?).item(&item("config", "menuConfig", None)?);
    if !cfg!(target_os = "macos") {
        help = help.separator().item(&about);
    }

    let mut menu = MenuBuilder::new(app);
    if cfg!(target_os = "macos") {
        menu = menu.item(
            &SubmenuBuilder::new(app, "Dyadox")
                .item(&about)
                .separator()
                .services()
                .separator()
                .hide()
                .hide_others()
                .show_all()
                .separator()
                .item(&quit)
                .build()?,
        );
    }
    menu.item(&file.build()?).item(&edit).item(&view).item(&help.build()?).build()
}

/// `folder/file.md` is enough to recognise it, the whole path would make the menu as wide as the screen.
fn short(path: &str) -> String {
    let p = Path::new(path);
    let name = |p: &Path| p.file_name().map(|n| n.to_string_lossy().into_owned());
    match (p.parent().and_then(name), name(p)) {
        (Some(dir), Some(name)) => format!("{name} – {dir}"),
        _ => path.to_string(),
    }
}

pub fn on_event(app: &AppHandle, event: MenuEvent) {
    let id = event.id().0.clone();
    let front = app.state::<Windows>().front.lock().unwrap().clone();
    let window = app.get_webview_window(&front);
    match id.as_str() {
        "quit" => windows::quit(app),
        "start" => {
            let _ = windows::show_start(app);
        }
        "close" => {
            if let Some(w) = window {
                let _ = w.close();
            }
        }
        "fullscreen" => {
            if let Some(w) = window {
                let _ = w.set_fullscreen(!w.is_fullscreen().unwrap_or(false));
            }
        }
        "reveal" => {
            if let Some(w) = app.state::<Windows>().watched(&front) {
                let _ = app.opener().reveal_item_in_dir(w.ws.target());
            }
        }
        "config" => {
            let _ = app.opener().open_path(app.state::<Prefs>().dir.to_string_lossy(), None::<&str>);
        }
        "new" | "open-file" | "open-folder" => choose(app, &id),
        _ if id.starts_with("recent-") => {
            let recent = id[7..].parse::<usize>().ok().and_then(|i| app.state::<Prefs>().app().recent.into_iter().nth(i));
            if let Some(r) = recent {
                // Looking for it can take long (a drive that hangs), and this is the thread of all windows
                let app = app.clone();
                tauri::async_runtime::spawn_blocking(move || windows::open_paths(&app, &[PathBuf::from(r.path)]));
            }
        }
        _ if EDITOR.iter().any(|(e, _)| *e == id) && front != START => {
            let _ = app.emit_to(front.as_str(), "command", id);
        }
        _ => {}
    }
}

/// Native dialog for "New …", "Open file …" and "Open folder …"; opens what was chosen.
pub fn choose(app: &AppHandle, what: &str) {
    let front = app.state::<Windows>().front.lock().unwrap().clone();
    let mut dialog = app.dialog().file();
    if let Some(window) = app.get_webview_window(&front) {
        dialog = dialog.set_parent(&window);
    }
    if let Some(w) = app.state::<Windows>().watched(&front) {
        dialog = dialog.set_directory(&w.ws.root);
    }
    let app = app.clone();
    match what {
        "open-folder" => dialog.set_title(text("menuOpenFolder")).pick_folder(move |p| {
            if let Some(p) = p.and_then(|p| p.into_path().ok()) {
                windows::open_paths(&app, &[p]);
            }
        }),
        "open-file" => dialog.set_title(text("menuOpenFile")).add_filter("Markdown", &["md", "markdown", "mdown", "mkd"]).pick_files(move |p| {
            let paths: Vec<PathBuf> = p.unwrap_or_default().into_iter().filter_map(|p| p.into_path().ok()).collect();
            if !paths.is_empty() {
                windows::open_paths(&app, &paths);
            }
        }),
        _ => dialog.set_title(text("menuNew")).add_filter("Markdown", &["md"]).set_file_name(format!("{}.md", text("nativeUntitled"))).save_file(move |p| {
            if let Some(p) = p.and_then(|p| p.into_path().ok()) {
                create(&app, p);
            }
        }),
    }
}

/// A new file has a name and a place from the start, so it can be saved by itself like every other. If there is one
/// already it is opened as it is, whatever the dialog said about replacing it.
fn create(app: &AppHandle, mut path: PathBuf) {
    if !windows::is_page(&path) {
        let mut name = path.file_name().unwrap_or_default().to_os_string();
        name.push(".md");
        path.set_file_name(name);
    }
    if !path.exists() {
        let title = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        if let Err(e) = crate::write::write(&path, format!("# {title}\n\n").as_bytes(), crate::write::Base::New, &path.to_string_lossy()) {
            app.dialog()
                .message(crate::messages::text_with("nativeCreateFailed", &[("path", &e.path), ("message", &e.detail)]))
                .title("Dyadox")
                .kind(tauri_plugin_dialog::MessageDialogKind::Error)
                .show(|_| {});
            return;
        }
    }
    windows::open_paths(app, &[path]);
}

/// Only what is in the list may be opened by its path from the start window.
pub fn open_recent(app: &AppHandle, path: &str) -> bool {
    let Some(r) = app.state::<Prefs>().app().recent.into_iter().find(|r| r.path == path) else {
        return false;
    };
    let ws = match r.kind {
        Kind::File => Workspace::file(Path::new(&r.path)),
        Kind::Folder => Workspace::folder(Path::new(&r.path)),
    };
    ws.and_then(|ws| windows::open(app, ws, None)).is_ok()
}
