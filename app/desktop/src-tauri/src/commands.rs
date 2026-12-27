//! What the interface may ask for. Every command that touches files takes the open file or folder of the window it comes
//! from; a page cannot name another window or a path outside. Which window may use which command: capabilities/*.json.
use crate::apply::{self, Change};
use crate::closing::Closing;
use crate::error::{At, Code, Fail, Result};
use crate::prefs::{Prefs, Recent};
use crate::watch::Watched;
use crate::windows::{self, START, Windows};
use crate::workspace::shown_in_pages;
use crate::write::{self, Base, Hash, Written, hex};
use crate::{Started, menu, messages, protocol};
use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::sync::Arc;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

/// Text files larger than this are not opened. Measured in WebKitGTK: with 1 MB a key takes 0.2 s, with 5 MB more than one
/// second, with 10 MB the window does not respond any more.
const MAX_TEXT: u64 = 5 * 1024 * 1024;
/// A text that is open already may grow: closing it off would leave the person with a text nobody can compare any more.
const MAX_OPEN: u64 = 20 * 1024 * 1024;
/// Texts of a folder that are sent at once (links, search); others are read one by one.
const MAX_TEXTS: u64 = 64 * 1024 * 1024;

/// Runs work with files on a thread of its own. A command would otherwise hold one of the few threads all windows share, and
/// a drive that hangs would stop windows that have nothing to do with it.
async fn off<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tauri::async_runtime::spawn_blocking(work).await.unwrap_or_else(|e| Err(Fail::new(Code::Io, "").detail(e)))
}

fn watched(window: &WebviewWindow) -> Result<Arc<Watched>> {
    window.state::<Windows>().watched(window.label()).ok_or_else(|| Fail::new(Code::NotAllowed, window.label()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Boot {
    /// 'start', 'file' or 'folder'
    kind: &'static str,
    /// The file (its name), or the page a folder was left with.
    page: Option<String>,
    /// Whole path, for display.
    path: String,
    /// What the address of every image and attachment starts with (protocol.rs).
    files: String,
    language: &'static str,
    platform: &'static str,
    recent: Vec<Entry>,
    restore: bool,
}

/// An entry of the list "recently used".
#[derive(Serialize)]
pub struct Entry {
    #[serde(flatten)]
    recent: Recent,
    /// Its folder with `~` for the home folder.
    folder: String,
    missing: bool,
}

fn recent(app: &AppHandle) -> Vec<Entry> {
    let home = app.path().home_dir().ok();
    let folder = |p: &str| {
        let dir = Path::new(p).parent().unwrap_or(Path::new("/"));
        match home.as_ref().and_then(|h| dir.strip_prefix(h).ok()) {
            Some(rest) => Path::new("~").join(rest).display().to_string(),
            None => dir.display().to_string(),
        }
    };
    app.state::<Prefs>()
        .app()
        .recent
        .into_iter()
        .map(|recent| Entry { folder: folder(&recent.path), missing: !Path::new(&recent.path).exists(), recent })
        .collect()
}

/// First call of every page: what this window shows.
#[tauri::command]
pub async fn boot(window: WebviewWindow) -> Result<Boot> {
    // Looks whether the recently used files are still there
    off(move || Ok(boot_now(&window))).await
}

fn boot_now(window: &WebviewWindow) -> Boot {
    let app = window.app_handle();
    let start = window.label() == START;
    let windows = app.state::<Windows>();
    let open = windows.lock();
    let (kind, page, path) = match open.get(window.label()) {
        Some(o) if o.watched.ws.only.is_some() => ("file", o.watched.ws.only.clone(), o.watched.ws.target()),
        Some(o) => ("folder", o.page.clone(), o.watched.ws.target()),
        None => ("start", None, Default::default()),
    };
    drop(open);
    Boot {
        kind,
        page,
        path: path.display().to_string(),
        files: protocol::base(),
        language: messages::language(),
        platform: std::env::consts::OS,
        recent: if start { recent(app) } else { Vec::new() },
        restore: app.state::<Prefs>().app().restore,
    }
}

/// The interface is there: from now on it is asked before its window closes.
#[tauri::command]
pub async fn ready(window: WebviewWindow, started: State<'_, Started>) -> Result<()> {
    // The start window has nothing to lose
    if window.label() != START {
        window.state::<Closing>().ready(window.label());
    }
    started.report(window.label());
    Ok(())
}

// --- Start window ----------------------------------------------------------------------------------------------------

#[tauri::command]
pub async fn choose(app: AppHandle, what: String) {
    menu::choose(&app, &what);
}

#[tauri::command]
pub async fn open_recent(app: AppHandle, path: String) -> Result<bool> {
    off(move || Ok(menu::open_recent(&app, &path))).await
}

#[tauri::command]
pub async fn forget_recent(app: AppHandle, path: String) -> Result<Vec<Entry>> {
    app.state::<Prefs>().forget(&path);
    let then = app.clone();
    let _ = app.run_on_main_thread(move || menu::set(&then));
    off(move || Ok(recent(&app))).await
}

#[tauri::command]
pub async fn set_restore(app: AppHandle, on: bool) {
    app.state::<Prefs>().change_app(|s| s.restore = on);
}

// --- Files -----------------------------------------------------------------------------------------------------------

#[derive(Serialize)]
pub struct FileEntry {
    path: String,
    #[serde(rename = "type")]
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<u64>,
}

#[derive(Serialize)]
pub struct List {
    root: String,
    files: Vec<FileEntry>,
    /// More entries than are listed (MAX_ENTRIES).
    truncated: bool,
}

#[tauri::command]
pub async fn list_files(window: WebviewWindow) -> Result<List> {
    let w = watched(&window)?;
    off(move || list_now(&w)).await
}

fn list_now(w: &Watched) -> Result<List> {
    if !w.ws.root.is_dir() {
        return Err(Fail::new(Code::NotFound, w.ws.root.display().to_string()));
    }
    let files = w.list().into_iter().map(|f| FileEntry { path: f.path, kind: if f.dir { "dir" } else { "file" }, size: (!f.dir).then_some(f.size) }).collect();
    let truncated = w.lock().truncated;
    Ok(List { root: w.ws.root.display().to_string(), files, truncated })
}

/// Files next to the single file that its text shows (images, .viz, layout.json). Those that exist are listed from now
/// on, all of them are watched.
#[tauri::command]
pub async fn show_neighbours(window: WebviewWindow, paths: Vec<String>) -> Result<bool> {
    let w = watched(&window)?;
    if w.ws.only.is_none() {
        return Ok(false);
    }
    off(move || Ok(want_now(&window, &w, paths))).await
}

fn want_now(window: &WebviewWindow, w: &Watched, paths: Vec<String>) -> bool {
    // A path that leads outside or names something else is not an error here: a page may contain anything
    let fine = paths.into_iter().filter(|p| shown_in_pages(p) && w.ws.existing(p).map_or_else(|e| e.code == Code::NotFound, |_| true));
    let new = w.want(fine);
    let any = !new.is_empty();
    if let Some(watch) = window.state::<Windows>().lock().get(window.label()).and_then(|o| o.watch.as_ref()) {
        watch.wanted(new);
    }
    any
}

/// Why a text could not be read. Only "not found" counts as an empty file in the interface, so it must be certain.
fn unread(mut e: Fail, root_is_there: bool) -> Fail {
    e.code = match e.code {
        Code::NotFound if !root_is_there => Code::Gone,
        Code::ReadOnly => Code::NoAccess,
        code => code,
    };
    e
}

fn limit(w: &Watched, path: &str) -> u64 {
    if w.has_text(path) { MAX_OPEN } else { MAX_TEXT }
}

/// One text as bytes: 1 if it may be changed, its version (32 bytes), then the content as it is in the file. Line endings and
/// encoding are up to the interface (local/textFormat.ts).
fn read(w: &Watched, path: &str) -> Result<(bool, Hash, Vec<u8>)> {
    let max = limit(w, path);
    let (real, bytes) =
        w.ws.existing(path)
            .and_then(|real| write::read_with_meta(&real, max, path).map(|(bytes, _)| (real, bytes)))
            .map_err(|e| unread(e, w.ws.root.is_dir()))?;
    let version = write::hash(&bytes);
    w.keep_text(path);
    w.lock().read(path, version);
    Ok((write::writable(&real), version, bytes))
}

#[tauri::command]
pub async fn read_text(window: WebviewWindow, path: String) -> Result<Response> {
    let w = watched(&window)?;
    off(move || {
        let (writable, version, bytes) = read(&w, &path)?;
        let mut out = Vec::with_capacity(33 + bytes.len());
        out.push(writable as u8);
        out.extend(version);
        out.extend(bytes);
        Ok(Response::new(out))
    })
    .await
}

/// All pages and views of a folder in one answer, each as: length of the path (4 bytes, little endian), path, length of the
/// content, then as in `read_text`.
#[tauri::command]
pub async fn read_texts(window: WebviewWindow) -> Result<Response> {
    let w = watched(&window)?;
    off(move || Ok(Response::new(read_all(&w)))).await
}

fn read_all(w: &Watched) -> Vec<u8> {
    let mut out = Vec::new();
    for f in w.list().into_iter().filter(|f| !f.dir && f.size <= limit(w, &f.path) && (windows::is_page(Path::new(&f.path)) || f.path.ends_with(".viz"))) {
        if out.len() as u64 + f.size > MAX_TEXTS {
            continue;
        }
        let Ok((writable, version, bytes)) = read(w, &f.path) else {
            continue;
        };
        out.extend((f.path.len() as u32).to_le_bytes());
        out.extend(f.path.as_bytes());
        out.extend((bytes.len() as u32).to_le_bytes());
        out.push(writable as u8);
        out.extend(version);
        out.extend(bytes);
    }
    out
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum Saved {
    Done {
        version: String,
        /// So large now that it could not be opened again.
        large: bool,
    },
    Conflict {
        conflict: bool,
        current: Option<String>,
    },
}

#[tauri::command]
pub async fn write_text(window: WebviewWindow, path: String, text: String, version: Option<String>) -> Result<Saved> {
    let w = watched(&window)?;
    off(move || write_now(&w, &path, &text, version.as_deref())).await
}

fn write_now(w: &Watched, path: &str, text: &str, version: Option<&str>) -> Result<Saved> {
    let real = w.ws.for_writing(path)?;
    let base = match version {
        Some(v) => Base::Version(write::unhex(v).ok_or_else(|| Fail::new(Code::Conflict, path))?),
        None => Base::New,
    };
    // Held while writing, so the watcher sees the own change only together with its version
    let mut snap = w.lock();
    Ok(match write::write_unless(&real, text.as_bytes(), base, path, &|| w.is_dropped())? {
        Written::Done(hash) => {
            if version.is_none() {
                snap.accept(w, path);
            }
            snap.knows(&w.ws, path, Some(hash));
            w.keep_text(path);
            Saved::Done { version: hex(&hash), large: text.len() as u64 > MAX_TEXT }
        }
        Written::Conflict(current) => Saved::Conflict { conflict: true, current: current.as_ref().map(hex) },
    })
}

/// An image or attachment: its bytes are the body of the call, the path is in the header `path` (percent-encoded).
#[tauri::command]
pub async fn write_raw(window: WebviewWindow, request: Request<'_>) -> Result<()> {
    let w = watched(&window)?;
    let (path, bytes) = named_bytes(&request, "path")?;
    let bytes = bytes.to_vec();
    off(move || {
        let real = w.ws.for_writing(&path)?;
        let mut snap = w.lock();
        write::write_raw(&real, &bytes, &path)?;
        snap.accept(&w, &path);
        Ok(())
    })
    .await
}

fn named_bytes<'a>(request: &'a Request<'_>, header: &str) -> Result<(String, &'a [u8])> {
    let name = request
        .headers()
        .get(header)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| percent_encoding::percent_decode_str(v).decode_utf8().ok())
        .ok_or_else(|| Fail::new(Code::Outside, ""))?;
    match request.body() {
        InvokeBody::Raw(bytes) => Ok((name.into_owned(), bytes)),
        InvokeBody::Json(_) => Err(Fail::new(Code::Io, name).detail("bytes expected")),
    }
}

#[tauri::command]
pub async fn remove(window: WebviewWindow, path: String) -> Result<()> {
    apply_changes(&window, vec![Change::Remove { path }]).await.map(|_| ())
}

#[tauri::command]
pub async fn rename(window: WebviewWindow, from: String, to: String) -> Result<()> {
    apply_changes(&window, vec![Change::Rename { from, to }]).await.map(|_| ())
}

#[tauri::command]
pub async fn apply(window: WebviewWindow, changes: Vec<Change>) -> Result<BTreeMap<String, String>> {
    apply_changes(&window, changes).await
}

async fn apply_changes(window: &WebviewWindow, changes: Vec<Change>) -> Result<BTreeMap<String, String>> {
    let w = watched(window)?;
    off(move || apply_now(&w, &changes)).await
}

fn apply_now(w: &Watched, changes: &[Change]) -> Result<BTreeMap<String, String>> {
    let mut snap = w.lock();
    let versions = apply::apply(&w.ws, changes, &apply::system_trash)?;
    for c in changes {
        match c {
            Change::Rename { from, to } => snap.renamed(w, from, to),
            Change::Remove { path } | Change::Write { path, .. } => snap.accept(w, path),
        }
    }
    for (path, version) in &versions {
        snap.knows(&w.ws, path, write::unhex(version));
    }
    Ok(versions)
}

#[tauri::command]
pub async fn mkdir(window: WebviewWindow, path: String) -> Result<()> {
    let w = watched(&window)?;
    off(move || {
        let real = w.ws.entry(&path)?;
        let mut snap = w.lock();
        fs::create_dir_all(real).at(&path)?;
        snap.accept(&w, &path);
        Ok(())
    })
    .await
}

/// The interface listens: report changes from outside.
#[tauri::command]
pub async fn watch(window: WebviewWindow) {
    windows::watch(window.app_handle(), window.label());
    if let Ok(w) = watched(&window) {
        let _ = off(move || {
            w.folders().iter().for_each(|dir| write::sweep(dir, std::time::SystemTime::now()));
            Ok(())
        })
        .await;
    }
}

/// The page shown in a folder.
#[tauri::command]
pub async fn opened(window: WebviewWindow, path: String) {
    if let Some(o) = window.state::<Windows>().lock().get_mut(window.label()) {
        if o.page.as_deref() == Some(&path) || o.watched.ws.only.is_some() {
            return;
        }
        o.page = Some(path);
    }
    windows::set_title(window.app_handle(), window.label());
    windows::save_session(window.app_handle());
}

#[tauri::command]
pub async fn open_parent(window: WebviewWindow, discard: bool) -> Option<windows::Parent> {
    windows::open_parent(window.app_handle(), window.label(), discard)
}

/// The person gave up what is not saved in this window.
#[tauri::command]
pub async fn drop_changes(window: WebviewWindow) {
    windows::drop_changes(window.app_handle(), window.label());
}

/// Shows a file or folder in the file manager; "" is the open one itself.
#[tauri::command]
pub async fn reveal(window: WebviewWindow, path: String) -> Result<()> {
    let w = watched(&window)?;
    off(move || {
        let real = if path.is_empty() { w.ws.target() } else { w.ws.existing(&path)? };
        window.opener().reveal_item_in_dir(real).map_err(|e| Fail::new(Code::Io, path).detail(e))
    })
    .await
}

/// An address in the browser or mail program; everything but http, https and mailto is refused (windows::open_outside).
#[tauri::command]
pub async fn open_link(window: WebviewWindow, url: tauri::Url) {
    windows::open_outside(window.app_handle(), window.label(), &url);
}

/// Saves something the editor offers for download (an exported diagram) where the person says. False: cancelled.
#[tauri::command]
pub async fn save_as(window: WebviewWindow, request: Request<'_>) -> Result<bool> {
    let (name, bytes) = named_bytes(&request, "name")?;
    let name = name.rsplit(['/', '\\']).next().unwrap_or_default().to_string();
    let mut dialog = window.dialog().file().set_parent(&window).set_file_name(&name);
    if let Ok(w) = watched(&window) {
        dialog = dialog.set_directory(&w.ws.root);
    }
    if let Some((_, ext)) = name.rsplit_once('.') {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
    }
    let bytes = bytes.to_vec();
    off(move || {
        let Some(path) = dialog.blocking_save_file().and_then(|p| p.into_path().ok()) else {
            return Ok(false);
        };
        write::write_raw(&path, &bytes, &path.to_string_lossy()).map(|_| true)
    })
    .await
}

// --- Closing ---------------------------------------------------------------------------------------------------------

#[derive(serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CloseAnswer {
    /// It has heard it: it saves, or asks the person because something could not be saved.
    Asking,
    Keep,
    Close,
}

/// Answer to `close-asked`.
#[tauri::command]
pub async fn close_answer(window: WebviewWindow, answer: CloseAnswer) {
    windows::answered(window.app_handle(), window.label(), &answer);
}

// --- Preferences -----------------------------------------------------------------------------------------------------

#[derive(Serialize, Default)]
pub struct AllPrefs {
    data: BTreeMap<&'static str, Map<String, Value>>,
    paths: BTreeMap<&'static str, String>,
    errors: BTreeMap<&'static str, String>,
}

fn target(window: &WebviewWindow) -> std::path::PathBuf {
    watched(window).map(|w| w.ws.target()).unwrap_or_default()
}

#[tauri::command]
pub async fn load_prefs(window: WebviewWindow) -> Result<AllPrefs> {
    let prefs = window.state::<Prefs>();
    let mut out = AllPrefs::default();
    for kind in ["settings", "state", "project"] {
        let file = prefs.file(kind, &target(&window))?;
        match prefs.read(&file) {
            Ok(m) => {
                out.data.insert(kind, m);
            }
            Err(e) => {
                out.errors.insert(kind, e);
            }
        }
        out.paths.insert(kind, file.display().to_string());
    }
    Ok(out)
}

#[tauri::command]
pub async fn save_prefs(window: WebviewWindow, kind: String, patch: Map<String, Value>) -> Result<()> {
    let prefs = window.state::<Prefs>();
    let outside = kind == "settings" && (patch.contains_key("ui.language") || patch.contains_key("ui.theme"));
    prefs.patch(&prefs.file(&kind, &target(&window))?, patch)?;
    if outside {
        windows::apply_settings(window.app_handle());
    }
    Ok(())
}

#[derive(Serialize)]
pub struct Keys {
    list: Value,
    path: String,
    error: Option<String>,
}

#[tauri::command]
pub async fn load_keys(prefs: State<'_, Prefs>) -> Result<Keys> {
    let path = prefs.key_bindings().display().to_string();
    Ok(match prefs.read_key_bindings() {
        Ok(list) => Keys { list, path, error: None },
        Err(e) => Keys { list: Value::Array(Vec::new()), path, error: Some(e) },
    })
}

#[tauri::command]
pub async fn save_keys(prefs: State<'_, Prefs>, list: Value) -> Result<()> {
    if !list.is_array() {
        return Err(Fail::new(Code::Io, "keybindings.json"));
    }
    prefs.write_key_bindings(&list)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_missing_file_is_not_found() {
        let code = |code, root| unread(Fail::new(code, "a.md"), root).code;
        assert_eq!(code(Code::NotFound, true), Code::NotFound);
        assert_eq!(code(Code::NotFound, false), Code::Gone);
        assert_eq!(code(Code::ReadOnly, true), Code::NoAccess);
        assert_eq!(code(Code::TooLarge, true), Code::TooLarge);
        assert_eq!(code(Code::Io, true), Code::Io);
    }
}
