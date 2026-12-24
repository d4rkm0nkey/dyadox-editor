//! The windows: one start window, and one per open file or folder. Here they are opened, found again, closed only after
//! their changes are saved, and remembered for the next start.
use crate::commands::CloseAnswer;
use crate::error::Result;
use crate::frame;
use crate::prefs::{Kind, Prefs, Session};
use crate::protocol;
use crate::watch::{Batch, Watch, Watched};
use crate::workspace::Workspace;
use crate::write::{hash, hex};
use crate::{menu, messages};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, Manager, Theme, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

pub const START: &str = "start";

/// What a window has open.
pub struct Open {
    pub watched: Arc<Watched>,
    pub watch: Option<Watch>,
    /// The page shown in a folder, for the title and for opening the window again.
    pub page: Option<String>,
    /// The interface runs and saves before it closes.
    pub ready: bool,
    /// Saved, or closed on purpose without saving.
    pub may_close: bool,
}

#[derive(Default)]
pub struct Windows {
    open: Mutex<BTreeMap<String, Open>>,
    /// Window in front, also while its menu is open.
    pub front: Mutex<String>,
    /// All windows are being closed: they stay in the list for the next start.
    pub quitting: AtomicBool,
}

impl Windows {
    pub fn lock(&self) -> MutexGuard<'_, BTreeMap<String, Open>> {
        self.open.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn watched(&self, label: &str) -> Option<Arc<Watched>> {
        self.lock().get(label).map(|o| o.watched.clone())
    }
}

pub fn kind_of(ws: &Workspace) -> Kind {
    if ws.only.is_some() { Kind::File } else { Kind::Folder }
}

fn setting_theme(app: &AppHandle) -> Option<Theme> {
    match app.state::<Prefs>().setting("ui.theme").as_deref() {
        Some("light") => Some(Theme::Light),
        Some("dark") => Some(Theme::Dark),
        _ => None,
    }
}

/// The system changed between light and dark.
pub fn redress(app: &AppHandle) {
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || frame::dress(&app, setting_theme(&app)));
}

/// Applies the settings that reach beyond the page: the language of the menu and the theme of the window frame.
pub fn apply_settings(app: &AppHandle) {
    messages::set_language(app.state::<Prefs>().setting("ui.language").as_deref());
    app.set_theme(setting_theme(app));
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || {
        menu::set(&app);
        frame::dress(&app, setting_theme(&app));
    });
}

/// Builder with everything both kinds of windows share, above all what a page may not do.
fn builder<'a>(app: &'a AppHandle, label: &str, title: &str) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let theme = setting_theme(app);
    let dark = frame::is_dark(app, theme);
    let (for_new, for_label) = (app.clone(), label.to_string());
    WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title(title)
        .theme(theme)
        .background_color(frame::color(dark))
        .min_inner_size(360.0, 320.0)
        .enable_clipboard_access()
        // Linux asks here for every frame, also for a video or web panel in a page, which is https. The window itself never
        // goes there: links are opened by the interface in the browser, forms are off (CSP), and see on_page_load.
        .on_navigation(|url| is_app(url) || matches!(url.scheme(), "https" | "about" | "blob" | "data") || is_file(url))
        .on_page_load(|window, load| {
            if load.event() == PageLoadEvent::Started && !is_app(load.url()) {
                let _ = window.navigate(app_url());
            }
        })
        // A link that wants a window of its own: the browser, or the program for the attachment
        .on_new_window(move |url, _| {
            open_outside(&for_new, &for_label, &url);
            NewWindowResponse::Deny
        })
}

fn app_url() -> Url {
    let url = if cfg!(windows) { "http://tauri.localhost/index.html" } else { "tauri://localhost/index.html" };
    url.parse().expect("a valid address")
}

fn is_app(url: &Url) -> bool {
    url.scheme() == "tauri"
        || url.host_str() == Some("tauri.localhost")
        || (cfg!(debug_assertions) && url.host_str() == Some("localhost") && url.scheme() == "http")
}

fn is_file(url: &Url) -> bool {
    url.scheme() == protocol::SCHEME || url.host_str() == Some("dyadox-file.localhost")
}

/// Opens an address outside the app: web and mail in their programs, a file of the open folder only if that can run nothing.
pub fn open_outside(app: &AppHandle, label: &str, url: &Url) {
    if matches!(url.scheme(), "https" | "http" | "mailto") && !is_file(url) {
        if let Err(e) = app.opener().open_url(url.as_str(), None::<&str>) {
            eprintln!("dyadox-desktop: {url}: {e}");
        }
        return;
    }
    if !is_file(url) {
        return;
    }
    let path = app.state::<Windows>().watched(label).zip(protocol::path_of(url.as_str())).and_then(|(w, rel)| w.ws.existing(&rel).ok());
    let Some(path) = path else { return };
    let shown = path.to_string_lossy().into_owned();
    let done = if protocol::opens_safely(&shown) { app.opener().open_path(shown.clone(), None::<&str>) } else { app.opener().reveal_item_in_dir(&path) };
    if let Err(e) = done {
        eprintln!("dyadox-desktop: {shown}: {e}");
    }
}

/// Brings a window to the front.
pub fn focus(window: &WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

pub fn show_start(app: &AppHandle) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window(START) {
        focus(&w);
        return Ok(());
    }
    // Files dropped here come with their paths (the web view itself would hide them)
    builder(app, START, "Dyadox").inner_size(860.0, 600.0).center().build()?;
    Ok(())
}

fn title(ws: &Workspace, page: Option<&str>) -> String {
    let name = |p: &Path| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| p.display().to_string());
    match (&ws.only, page) {
        (Some(file), _) => format!("{file} – {}", name(&ws.root)),
        (None, Some(page)) => format!("{page} – {}", name(&ws.root)),
        (None, None) => name(&ws.root),
    }
}

/// Opens a file or folder in a window of its own, or shows the window that already has it open.
pub fn open(app: &AppHandle, ws: Workspace, page: Option<String>) -> Result<()> {
    let windows = app.state::<Windows>();
    let target = ws.target();
    let here = windows.lock().iter().find(|(_, o)| o.watched.ws.target() == target).map(|(label, _)| label.clone());
    if let Some(window) = here.and_then(|label| app.get_webview_window(&label)) {
        focus(&window);
        return Ok(());
    }
    let kind = kind_of(&ws);
    // The label stays the same for a file, so its window comes back where it was (tauri-plugin-window-state)
    let id = hex(&hash(target.as_os_str().as_encoded_bytes()));
    let label = (0..)
        .map(|n| if n == 0 { format!("doc-{}", &id[..16]) } else { format!("doc-{}-{n}", &id[..16]) })
        .find(|l| app.get_webview_window(l).is_none())
        .expect("endless");
    let title = title(&ws, page.as_deref());
    windows.lock().insert(label.clone(), Open { watched: Watched::new(ws), watch: None, page, ready: false, may_close: false });
    let size = if kind == Kind::Folder { (1180.0, 800.0) } else { (980.0, 800.0) };
    let built = builder(app, &label, &title)
        .inner_size(size.0, size.1)
        // Images dropped into a page go to the editor (as in a browser)
        .disable_drag_drop_handler()
        .build();
    if let Err(e) = built {
        windows.lock().remove(&label);
        return Err(crate::error::Fail::new(crate::error::Code::Io, target.display().to_string()).detail(e));
    }
    app.state::<Prefs>().remember(&target, kind);
    save_session(app);
    // Back to the start window with the menu; it does not lie behind the first page
    if let Some(start) = app.get_webview_window(START) {
        let _ = start.close();
    }
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || menu::set(&app));
    Ok(())
}

/// The folder of the open file in the same window. No dialog is needed: the person chose the file in it and asks for
/// exactly this folder with a click; the window is allowed to use it from here on.
pub fn open_parent(app: &AppHandle, label: &str) -> Option<()> {
    let windows = app.state::<Windows>();
    let target = {
        let mut open = windows.lock();
        let o = open.get_mut(label)?;
        let page = o.watched.ws.only.clone()?;
        let ws = Workspace { root: o.watched.ws.root.clone(), only: None };
        o.watch = None;
        o.watched = Watched::new(ws);
        o.page = Some(page);
        o.watched.ws.target()
    };
    app.state::<Prefs>().remember(&target, Kind::Folder);
    save_session(app);
    set_title(app, label);
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || menu::set(&app));
    Some(())
}

pub fn set_title(app: &AppHandle, label: &str) {
    let title = app.state::<Windows>().lock().get(label).map(|o| title(&o.watched.ws, o.page.as_deref()));
    if let Some((title, window)) = title.zip(app.get_webview_window(label)) {
        let _ = window.set_title(&title);
    }
}

/// Starts following changes on disk for a window; what comes out goes to its interface.
pub fn watch(app: &AppHandle, label: &str) {
    let windows = app.state::<Windows>();
    let Some(watched) = windows.watched(label) else {
        return;
    };
    let (to, name) = (app.clone(), label.to_string());
    let watch = Watch::start(watched, move |batch: Batch| {
        let _ = to.emit_to(name.as_str(), "files", batch);
    });
    if let Some(o) = windows.lock().get_mut(label) {
        o.watch = Some(watch);
    }
}

/// Notes the open windows, so that they come back after a crash or when the computer is shut down.
pub fn save_session(app: &AppHandle) {
    let windows = app.state::<Windows>();
    if windows.quitting.load(Ordering::SeqCst) {
        return;
    }
    let list: Vec<Session> = windows
        .lock()
        .values()
        .map(|o| Session {
            path: o.watched.ws.target().to_string_lossy().into_owned(),
            kind: kind_of(&o.watched.ws),
            page: if o.watched.ws.only.is_none() { o.page.clone() } else { None },
        })
        .collect();
    app.state::<Prefs>().change_app(|s| s.windows = list);
}

/// Opens the windows of the last time. True if there was at least one.
pub fn restore(app: &AppHandle) -> bool {
    let state = app.state::<Prefs>().app();
    if !state.restore {
        return false;
    }
    let mut any = false;
    for s in state.windows {
        let ws = match s.kind {
            Kind::File => Workspace::file(Path::new(&s.path)),
            Kind::Folder => Workspace::folder(Path::new(&s.path)),
        };
        any |= ws.and_then(|ws| open(app, ws, s.page)).is_ok();
    }
    any
}

/// Is this a file the app edits?
pub fn is_page(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| ["md", "markdown", "mdown", "mkd"].contains(&e.to_ascii_lowercase().as_str()))
}

/// Opens paths from outside: the command line, the file manager, dropped files. What cannot be opened is named in a dialog.
pub fn open_paths(app: &AppHandle, paths: &[PathBuf]) {
    let mut problems = Vec::new();
    for path in paths {
        let shown = path.display().to_string();
        let ws = if path.is_dir() {
            Workspace::folder(path)
        } else if !path.exists() {
            problems.push(messages::text_with("nativeNotFound", &[("path", &shown)]));
            continue;
        } else if !is_page(path) {
            problems.push(messages::text_with("nativeNotMarkdown", &[("path", &shown)]));
            continue;
        } else {
            Workspace::file(path)
        };
        if let Err(e) = ws.and_then(|ws| open(app, ws, None)) {
            problems.push(messages::text_with("nativeOpenFailed", &[("path", &shown), ("message", &e.detail)]));
        }
    }
    if !problems.is_empty() {
        if app.webview_windows().is_empty() {
            let _ = show_start(app);
        }
        app.dialog().message(problems.join("\n")).title("Dyadox").kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::Ok).show(|_| {});
    }
}

/// Paths of a command line. `--flags` are ignored, `file://` addresses are understood.
pub fn paths_of(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<PathBuf> {
    args.into_iter()
        .filter(|a| !a.starts_with('-') && !a.is_empty())
        .filter_map(|a| match Url::parse(&a) {
            Ok(url) if url.scheme() == "file" => url.to_file_path().ok(),
            _ => Some(cwd.join(a)),
        })
        .collect()
}

#[derive(Clone, Serialize)]
struct Nothing {}

/// The person wants to close a window. True: right away. False: its interface saves first and then closes it.
pub fn may_close(app: &AppHandle, label: &str) -> bool {
    let windows = app.state::<Windows>();
    if windows.lock().get(label).is_none_or(|o| o.may_close || !o.ready) {
        return true;
    }
    let _ = app.emit_to(label, "close-asked", Nothing {});
    // An interface that does not answer must not make the window immortal
    let (app, label) = (app.clone(), label.to_string());
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(8));
        let silent = app.state::<Windows>().lock().get(&label).is_some_and(|o| !o.may_close && o.ready);
        if silent && !app.state::<Asking>().0.load(Ordering::SeqCst) {
            ask_to_close(&app, &label);
        }
    });
    false
}

/// Is a question about closing on the screen?
#[derive(Default)]
pub struct Asking(pub AtomicBool);

pub fn answered(app: &AppHandle, label: &str, answer: &CloseAnswer) {
    app.state::<Asking>().0.store(matches!(answer, CloseAnswer::Asking), Ordering::SeqCst);
    match answer {
        CloseAnswer::Asking => {}
        CloseAnswer::Close => close_now(app, label),
        // Whoever keeps a window does not want to quit any more
        CloseAnswer::Keep => app.state::<Windows>().quitting.store(false, Ordering::SeqCst),
    }
}

/// The interface does not answer, so it cannot ask either: a native question.
fn ask_to_close(app: &AppHandle, label: &str) {
    let Some(window) = app.get_webview_window(label) else {
        return;
    };
    app.state::<Asking>().0.store(true, Ordering::SeqCst);
    let (then, name) = (app.clone(), label.to_string());
    app.dialog()
        .message(messages::text("nativeNoAnswer"))
        .title("Dyadox")
        .kind(MessageDialogKind::Warning)
        .parent(&window)
        .buttons(MessageDialogButtons::OkCancelCustom(messages::text("nativeCloseAnyway"), messages::text("nativeKeepOpen")))
        .show(move |close| answered(&then, &name, if close { &CloseAnswer::Close } else { &CloseAnswer::Keep }));
}

pub fn close_now(app: &AppHandle, label: &str) {
    if let Some(o) = app.state::<Windows>().lock().get_mut(label) {
        o.may_close = true;
    }
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.close();
    }
}

/// A window is gone.
pub fn closed(app: &AppHandle, label: &str) {
    if app.state::<Windows>().lock().remove(label).is_some() {
        save_session(app);
    }
}

/// Closes all windows, each after saving; the app ends with the last one. They are opened again at the next start.
pub fn quit(app: &AppHandle) {
    save_session(app);
    app.state::<Windows>().quitting.store(true, Ordering::SeqCst);
    let all = app.webview_windows();
    if all.is_empty() {
        app.exit(0);
    }
    for window in all.values() {
        let _ = window.close();
    }
}
