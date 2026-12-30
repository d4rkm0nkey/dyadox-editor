//! Settings, shortcuts and what the app remembers, as readable files in the configuration folder of the app
//! (Linux ~/.config/dev.dyadox.desktop, macOS ~/Library/Application Support/…, Windows %APPDATA%\…):
//!
//!   settings.json, keybindings.json   what the person sets; may be edited by hand
//!   state.json, projects/*.json       what the editor remembers, in general and per file or folder
//!   app.json                          recently used, open windows (this file)
use crate::error::{At, Code, Fail, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const MAX_RECENT: usize = 20;

pub struct Prefs {
    pub dir: PathBuf,
    /// One change at a time: every write is a patch on the current content, so two windows do not overwrite each other.
    one: Mutex<()>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    File,
    Folder,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Recent {
    pub path: String,
    pub kind: Kind,
}

/// A window that was open, with the page shown in it (only for a folder).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Session {
    pub path: String,
    pub kind: Kind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppState {
    pub recent: Vec<Recent>,
    pub windows: Vec<Session>,
    /// Open the windows of the last time again.
    pub restore: bool,
}

impl Default for AppState {
    fn default() -> Self {
        AppState { recent: Vec::new(), windows: Vec::new(), restore: true }
    }
}

fn read_json(path: &Path) -> std::result::Result<Option<Value>, String> {
    match fs::read_to_string(path) {
        Ok(s) if s.trim().is_empty() => Ok(None),
        Ok(s) => serde_json::from_str(&s).map(Some).map_err(|e| format!("{}: {e}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

/// Follows a link first: people keep their settings elsewhere and link them (dotfiles).
fn write_json(path: &Path, value: &impl Serialize) -> std::io::Result<()> {
    let path = dunce::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let dir = path.parent().unwrap_or(Path::new("."));
    fs::create_dir_all(dir)?;
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer_pretty(&mut temp, value)?;
    temp.write_all(b"\n")?;
    temp.persist(path)?;
    Ok(())
}

impl Prefs {
    pub fn new(dir: PathBuf) -> Self {
        Prefs { dir, one: Mutex::new(()) }
    }

    pub fn file(&self, kind: &str, target: &Path) -> Result<PathBuf> {
        match kind {
            "settings" | "state" => Ok(self.dir.join(format!("{kind}.json"))),
            "project" => {
                let id = crate::write::hex(&crate::write::hash(target.as_os_str().as_encoded_bytes()));
                let name: String = target
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .chars()
                    .map(|c| if c.is_ascii_alphanumeric() || ".-_".contains(c) { c } else { '_' })
                    .collect();
                Ok(self.dir.join("projects").join(format!("{name}-{}.json", &id[..12])))
            }
            _ => Err(Fail::new(Code::Outside, kind)),
        }
    }

    /// An object; a missing file is an empty one, a broken file an error.
    pub fn read(&self, file: &Path) -> std::result::Result<Map<String, Value>, String> {
        match read_json(file)? {
            None => Ok(Map::new()),
            Some(Value::Object(m)) => Ok(m),
            Some(_) => Err(format!("{}: not an object", file.display())),
        }
    }

    /// Sets keys, or removes them with null. A broken file is never overwritten, so that work by hand is not lost.
    pub fn patch(&self, file: &Path, patch: Map<String, Value>) -> Result<()> {
        let _one = self.one.lock().unwrap_or_else(|e| e.into_inner());
        let shown = file.display().to_string();
        let mut all = self.read(file).map_err(|e| Fail::new(Code::Io, &shown).detail(e))?;
        for (k, v) in patch {
            if v.is_null() {
                all.remove(&k)
            } else {
                all.insert(k, v)
            };
        }
        all.sort_keys();
        write_json(file, &all).at(&shown)
    }

    pub fn key_bindings(&self) -> PathBuf {
        self.dir.join("keybindings.json")
    }

    pub fn read_key_bindings(&self) -> std::result::Result<Value, String> {
        Ok(read_json(&self.key_bindings())?.unwrap_or(Value::Array(Vec::new())))
    }

    pub fn write_key_bindings(&self, list: &Value) -> Result<()> {
        write_json(&self.key_bindings(), list).at("keybindings.json")
    }

    pub fn setting(&self, key: &str) -> Option<String> {
        self.read(&self.dir.join("settings.json")).ok()?.get(key)?.as_str().map(str::to_string)
    }

    pub fn app(&self) -> AppState {
        // Broken by hand: start anew, it only holds what the app remembers
        read_json(&self.dir.join("app.json")).ok().flatten().and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default()
    }

    pub fn change_app(&self, change: impl FnOnce(&mut AppState)) {
        let _one = self.one.lock().unwrap_or_else(|e| e.into_inner());
        let mut app = self.app();
        change(&mut app);
        if let Err(e) = write_json(&self.dir.join("app.json"), &app) {
            eprintln!("dyadox-desktop: app.json: {e}");
        }
    }

    pub fn remember(&self, path: &Path, kind: Kind) {
        // The list is JSON: a path that is not UTF-8 could not be opened from it
        let Some(path) = path.to_str().map(str::to_string) else { return };
        self.change_app(|app| {
            app.recent.retain(|r| r.path != path);
            app.recent.insert(0, Recent { path, kind });
            app.recent.truncate(MAX_RECENT);
        });
    }

    pub fn forget(&self, path: &str) {
        self.change_app(|app| app.recent.retain(|r| r.path != path));
    }
}
