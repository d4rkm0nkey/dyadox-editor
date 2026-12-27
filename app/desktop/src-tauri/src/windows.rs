//! The windows: one start window, and one per open file or folder. Here they are opened, found again, closed only after
//! their changes are saved, and remembered for the next start.
use crate::closing::{Ask, Closing};
use crate::commands::CloseAnswer;
use crate::error::Result;
use crate::frame;
use crate::prefs::{Kind, Prefs, Session};
use crate::protocol;
use crate::watch::{Batch, Watch, Watched};
use crate::workspace::{Workspace, hidden};
use crate::write::{hash, hex};
use crate::{menu, messages, webview};
use serde::Serialize;
use std::collections::BTreeMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tauri::webview::NewWindowResponse;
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
    /// Its window exists. Until then the entry only reserves the file, so that a second start does not open it too.
    built: bool,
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
    webview::come_back(WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into())))
        .title(title)
        .theme(theme)
        .background_color(frame::color(dark))
        .min_inner_size(360.0, 320.0)
        .enable_clipboard_access()
        .on_navigation(webview::may_load)
        // A link that wants a window of its own: the browser, or the program for the attachment
        .on_new_window(move |url, _| {
            open_outside(&for_new, &for_label, &url);
            NewWindowResponse::Deny
        })
}

pub fn app_url() -> Url {
    let url = if cfg!(windows) { "http://tauri.localhost/index.html" } else { "tauri://localhost/index.html" };
    url.parse().expect("a valid address")
}

pub fn is_app(url: &Url) -> bool {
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
    webview::guard(&builder(app, START, "Dyadox").inner_size(860.0, 600.0).center().build()?);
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

/// Takes the file or folder for a new window, in one step: whoever comes a moment later gets the label of the first.
fn reserve(windows: &Windows, ws: &Workspace, page: Option<String>, taken: impl Fn(&str) -> bool, leaving: impl Fn(&str) -> bool) -> Reserved {
    let target = ws.target();
    let mut open = windows.lock();
    // A window that is just closing is not shown again
    if let Some((label, o)) = open.iter().find(|(label, o)| o.watched.ws.target() == target && !leaving(label) && (!o.built || taken(label))) {
        return Reserved::Before { label: label.clone(), built: o.built };
    }
    // The label stays the same for a file, so its window comes back where it was (tauri-plugin-window-state)
    let id = hex(&hash(target.as_os_str().as_encoded_bytes()));
    let label = (0..)
        .map(|n| if n == 0 { format!("doc-{}", &id[..16]) } else { format!("doc-{}-{n}", &id[..16]) })
        .find(|l| !open.contains_key(l) && !taken(l))
        .expect("endless");
    open.insert(label.clone(), Open { watched: Watched::new(ws.clone()), watch: None, page, built: false });
    Reserved::New(label)
}

#[derive(Debug, PartialEq, Eq)]
enum Reserved {
    New(String),
    /// Somebody has it open, or is about to.
    Before {
        label: String,
        built: bool,
    },
}

/// Opens a file or folder in a window of its own, or shows the window that already has it open.
pub fn open(app: &AppHandle, ws: Workspace, page: Option<String>) -> Result<()> {
    let windows = app.state::<Windows>();
    let title = title(&ws, page.as_deref());
    let label = match reserve(&windows, &ws, page, |l| app.get_webview_window(l).is_some(), |l| app.state::<Closing>().is_leaving(l)) {
        Reserved::New(label) => label,
        // It comes to the front by itself once it is built
        Reserved::Before { built: false, .. } => return Ok(()),
        Reserved::Before { label, .. } => {
            if let Some(window) = app.get_webview_window(&label) {
                focus(&window);
            }
            return Ok(());
        }
    };
    let (target, kind) = (ws.target(), kind_of(&ws));
    let size = if kind == Kind::Folder { (1180.0, 800.0) } else { (980.0, 800.0) };
    let built = builder(app, &label, &title)
        .inner_size(size.0, size.1)
        // Images dropped into a page go to the editor (as in a browser)
        .disable_drag_drop_handler()
        .build();
    match built {
        Ok(window) => webview::guard(&window),
        Err(e) => {
            // Only the own entry: no other can have this label
            windows.lock().remove(&label);
            return Err(crate::error::Fail::new(crate::error::Code::Io, target.display().to_string()).detail(e));
        }
    }
    if let Some(o) = windows.lock().get_mut(&label) {
        o.built = true;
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

/// Where the folder of a file is shown now.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Parent {
    Here,
    Elsewhere,
}

/// The folder of the open file in the same window. No dialog is needed: the person chose the file in it and asks for
/// exactly this folder with a click; the window is allowed to use it from here on.
///
/// `discard`: what is not saved was given up. If another window already shows the folder, that one comes to the front with
/// the page, and this one has nothing left to do.
pub fn open_parent(app: &AppHandle, label: &str, discard: bool) -> Option<Parent> {
    let windows = app.state::<Windows>();
    let target = {
        let mut open = windows.lock();
        let (page, ws) = {
            let ws = &open.get(label)?.watched.ws;
            (ws.only.clone()?, Workspace { root: ws.root.clone(), only: None })
        };
        // The folder would not show it
        if hidden(&page) {
            return None;
        }
        if discard {
            open.get(label)?.watched.drop_changes();
        }
        let target = ws.target();
        let closing = app.state::<Closing>();
        let other = open.iter().find(|(l, o)| *l != label && o.watched.ws.target() == target && !closing.is_leaving(l)).map(|(l, _)| l.clone());
        if let Some(other) = other {
            drop(open);
            if let Some(window) = app.get_webview_window(&other) {
                let _ = app.emit_to(other.as_str(), "show", page);
                focus(&window);
            }
            return Some(Parent::Elsewhere);
        }
        let o = open.get_mut(label)?;
        o.watch = None;
        let old = std::mem::replace(&mut o.watched, Watched::new(ws));
        // Grown since it was opened: it stays readable here too
        if old.has_text(&page) {
            o.watched.keep_text(&page);
        }
        o.page = Some(page);
        o.watched.ws.target()
    };
    app.state::<Prefs>().remember(&target, Kind::Folder);
    save_session(app);
    set_title(app, label);
    let app = app.clone();
    let _ = app.clone().run_on_main_thread(move || menu::set(&app));
    Some(Parent::Here)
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
        .filter_map(|o| {
            // JSON holds no other path than one in UTF-8: such a window does not come back, but it opens
            let path = o.watched.ws.target().to_str()?.to_string();
            Some(Session { path, kind: kind_of(&o.watched.ws), page: if o.watched.ws.only.is_none() { o.page.clone() } else { None } })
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
pub fn paths_of(args: impl IntoIterator<Item = OsString>, cwd: &Path) -> Vec<PathBuf> {
    args.into_iter()
        .filter(|a| !a.as_encoded_bytes().starts_with(b"-") && !a.is_empty())
        .filter_map(|a| match a.to_str().map(Url::parse) {
            Some(Ok(url)) if url.scheme() == "file" => url.to_file_path().ok(),
            _ => Some(cwd.join(a)),
        })
        .collect()
}

/// The folder an AppImage was called in. Its start script changes into the image; the original folder is in OWD, or, if it
/// was unpacked instead of mounted (APPIMAGE_EXTRACT_AND_RUN), only in PWD. These variables also reach programs that are
/// started from another AppImage, e.g. a terminal: they count only if this program (`exe`) lies in the image.
pub fn original_folder(here: &Path, exe: &Path, var: impl Fn(&str) -> Option<PathBuf>) -> Option<PathBuf> {
    let image = var("APPDIR").filter(|dir| !dir.as_os_str().is_empty()).map(|dir| dunce::canonicalize(&dir).unwrap_or(dir))?;
    if !exe.starts_with(&image) {
        return None;
    }
    let fine = |p: &PathBuf| p.is_absolute() && p.is_dir();
    var("OWD").filter(fine).or_else(|| var("PWD").filter(|_| here.starts_with(&image)).filter(fine))
}

/// The same command line in plain text, if one of its paths is not UTF-8 (names from old systems and archives) or it was
/// called in such a folder: a running app is handed the arguments and the folder as text. An address can hold any bytes.
/// `moved`: it was called in another folder than the one it runs in, and a running app would only be told the latter.
/// None: nothing to change, also after it was changed once.
#[cfg(any(unix, test))]
pub fn plain_arguments(args: &[OsString], cwd: &Path, moved: bool) -> Option<Vec<OsString>> {
    let plain = |a: &OsString| match a.to_str() {
        Some(text) if moved && cwd.to_str().is_some() && !text.is_empty() && !text.starts_with('-') && !text.starts_with("file:") => cwd.join(a).into(),
        Some(text) if cwd.to_str().is_some() || text.is_empty() || text.starts_with('-') || text.starts_with("file:") => a.clone(),
        _ => Url::from_file_path(cwd.join(a)).map_or_else(|()| a.clone(), |u| u.as_str().into()),
    };
    let new: Vec<OsString> = args.iter().map(plain).collect();
    (new != args && new.iter().all(|a| a.to_str().is_some())).then_some(new)
}

/// Files that arrive before the app is set up: macOS hands over the file of a double click as an event, and a second start
/// may be quicker than the first one.
pub struct Early(Mutex<Option<Vec<PathBuf>>>);

impl Default for Early {
    fn default() -> Self {
        Early(Mutex::new(Some(Vec::new())))
    }
}

impl Early {
    /// Gives the paths back if they can be opened now, otherwise keeps them for `start`.
    pub fn arrive(&self, paths: Vec<PathBuf>) -> Option<Vec<PathBuf>> {
        match &mut *self.0.lock().unwrap_or_else(|e| e.into_inner()) {
            Some(early) => {
                early.extend(paths);
                None
            }
            None => Some(paths),
        }
    }

    /// The app is set up: what came before.
    pub fn start(&self) -> Vec<PathBuf> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).take().unwrap_or_default()
    }
}

#[derive(Clone, Serialize)]
struct Nothing {}

/// Time for a sign of life. The interface answers at once, before it saves.
const SILENCE: Duration = Duration::from_secs(8);

/// The person wants to close a window. True: right away. False: its interface saves first and then closes it.
pub fn may_close(app: &AppHandle, label: &str) -> bool {
    let attempt = match app.state::<Closing>().ask(label) {
        Ask::Close => return true,
        Ask::Wait(attempt) => attempt,
    };
    let _ = app.emit_to(label, "close-asked", Nothing {});
    // An interface that does not answer must not make the window immortal
    if let Some(attempt) = attempt {
        let (app, label) = (app.clone(), label.to_string());
        std::thread::spawn(move || {
            std::thread::sleep(SILENCE);
            if app.state::<Closing>().is_silent(&label, attempt) {
                ask_to_close(&app, &label);
            }
        });
    }
    false
}

pub fn answered(app: &AppHandle, label: &str, answer: &CloseAnswer) {
    let closing = app.state::<Closing>();
    closing.answered(label);
    match answer {
        CloseAnswer::Asking => {}
        CloseAnswer::Close => {
            closing.allow(label);
            if let Some(w) = app.get_webview_window(label) {
                let _ = w.close();
            }
        }
        CloseAnswer::Keep => {
            // Whoever keeps a window does not want to quit any more
            if app.state::<Windows>().quitting.swap(false, Ordering::SeqCst) {
                save_session(app);
            }
        }
    }
}

/// The interface does not answer, so it cannot ask either: a native question.
fn ask_to_close(app: &AppHandle, label: &str) {
    let Some(window) = app.get_webview_window(label) else {
        return;
    };
    let (then, name) = (app.clone(), label.to_string());
    app.dialog()
        .message(messages::text("nativeNoAnswer"))
        .title("Dyadox")
        .kind(MessageDialogKind::Warning)
        .parent(&window)
        .buttons(MessageDialogButtons::OkCancelCustom(messages::text("nativeCloseAnyway"), messages::text("nativeKeepOpen")))
        .show(move |close| {
            then.state::<Closing>().kept(&name);
            if close {
                drop_changes(&then, &name);
            }
            answered(&then, &name, if close { &CloseAnswer::Close } else { &CloseAnswer::Keep });
        });
}

/// The person closes without saving: nothing of it is written any more, also not by a save that is under way.
pub fn drop_changes(app: &AppHandle, label: &str) {
    if let Some(w) = app.state::<Windows>().watched(label) {
        w.drop_changes();
    }
}

/// A window is gone. Whatever still runs for it was given up, otherwise it would have waited.
pub fn closed(app: &AppHandle, label: &str) {
    drop_changes(app, label);
    app.state::<Closing>().closed(label);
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

#[cfg(test)]
mod tests {
    use super::*;

    fn file() -> (tempfile::TempDir, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.md"), "a").unwrap();
        let ws = Workspace::file(&dir.path().join("a.md")).unwrap();
        (dir, ws)
    }

    #[test]
    fn many_starts_with_one_file_make_one_window() {
        let (_dir, ws) = file();
        let windows = Windows::default();
        let all: Vec<Reserved> = std::thread::scope(|s| {
            let threads: Vec<_> = (0..32).map(|_| s.spawn(|| reserve(&windows, &ws, None, |_| false, |_| false))).collect();
            threads.into_iter().map(|t| t.join().unwrap()).collect()
        });
        assert_eq!(all.iter().filter(|r| matches!(r, Reserved::New(_))).count(), 1);
        assert_eq!(windows.lock().len(), 1);
        // Still reserved while it is being built, shown once it is
        assert!(matches!(reserve(&windows, &ws, None, |_| false, |_| false), Reserved::Before { built: false, .. }));
        let label = windows.lock().keys().next().unwrap().clone();
        windows.lock().get_mut(&label).unwrap().built = true;
        assert_eq!(reserve(&windows, &ws, None, |l| l == label, |_| false), Reserved::Before { label: label.clone(), built: true });
        // Being closed right now: a new window under a new name, and its entry is not touched by the old one going
        let Reserved::New(second) = reserve(&windows, &ws, None, |l| l == label, |l| l == label) else { panic!("a new window") };
        assert_ne!(second, label);
        windows.lock().remove(&label);
        assert!(windows.lock().contains_key(&second));
    }

    #[test]
    fn files_that_come_before_the_app_is_ready_wait() {
        let early = Early::default();
        assert_eq!(early.arrive(vec!["/a.md".into()]), None);
        assert_eq!(early.arrive(vec!["/b.md".into()]), None);
        assert_eq!(early.start(), [PathBuf::from("/a.md"), PathBuf::from("/b.md")]);
        assert_eq!(early.arrive(vec!["/c.md".into()]), Some(vec!["/c.md".into()]));
        assert!(early.start().is_empty());
    }

    #[test]
    fn an_appimage_knows_where_it_was_called() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        let (image, docs) = (root.join("image"), root.join("docs"));
        let usr = image.join("usr");
        std::fs::create_dir_all(&usr).unwrap();
        std::fs::create_dir(&docs).unwrap();
        let exe = usr.join("dyadox-desktop");
        let from = |here: &Path, exe: &Path, vars: &[(&str, &Path)]| original_folder(here, exe, |n| vars.iter().find(|v| v.0 == n).map(|v| v.1.to_path_buf()));
        assert_eq!(from(&usr, &exe, &[("APPDIR", &image), ("OWD", &docs), ("PWD", &root)]).as_deref(), Some(docs.as_path()));
        assert_eq!(from(&usr, &exe, &[("APPDIR", &image), ("PWD", &docs)]).as_deref(), Some(docs.as_path()), "unpacked");
        assert_eq!(from(&docs, &exe, &[("APPDIR", &image), ("PWD", &root)]), None, "it did not change the folder");
        assert_eq!(from(&docs, Path::new("/usr/bin/dyadox-desktop"), &[("APPDIR", &image), ("OWD", &root)]), None, "called from another AppImage");
        assert_eq!(from(&docs, &exe, &[]), None);
    }

    #[test]
    fn command_lines_of_any_bytes() {
        let cwd = Path::new(if cfg!(windows) { "C:\\docs" } else { "/docs" });
        let args = |list: &[&str]| list.iter().map(OsString::from).collect::<Vec<_>>();
        assert_eq!(paths_of(args(&["--flag", "", "a.md"]), cwd), [cwd.join("a.md")]);
        assert_eq!(plain_arguments(&args(&["a.md", "é.md"]), cwd, false), None);
        // An AppImage runs in another folder: whole paths, so that a running app finds the files
        let whole = plain_arguments(&args(&["--x", "a.md", "é/b.md", "file:///c.md"]), cwd, true).unwrap();
        assert_eq!(whole, [OsString::from("--x"), cwd.join("a.md").into(), cwd.join("é/b.md").into(), "file:///c.md".into()]);
        assert_eq!(plain_arguments(&whole, cwd, true), None, "only once");
        #[cfg(unix)]
        {
            use std::os::unix::ffi::OsStringExt;
            let latin = OsString::from_vec(b"caf\xe9 100%.md".to_vec());
            assert_eq!(paths_of([latin.clone()], cwd), [cwd.join(&latin)]);
            let plain = plain_arguments(&[latin.clone(), "b.md".into()], cwd, false).unwrap();
            assert_eq!(plain, args(&["file:///docs/caf%E9%20100%25.md", "b.md"]));
            assert_eq!(plain_arguments(&plain, cwd, false), None, "only once");
            assert_eq!(paths_of(plain, cwd), [cwd.join(&latin), cwd.join("b.md")], "and back again");
            // Called in such a folder, whose name would not survive either
            let there = cwd.join(&latin);
            let plain = plain_arguments(&args(&["--x", "b.md"]), &there, false).unwrap();
            assert_eq!(plain, args(&["--x", "file:///docs/caf%E9%20100%25.md/b.md"]));
            assert_eq!(plain_arguments(&plain, &there, false), None);
            assert_eq!(plain_arguments(&[latin], Path::new(""), false), None, "what cannot be written as an address stays as it is");
        }
    }
}
