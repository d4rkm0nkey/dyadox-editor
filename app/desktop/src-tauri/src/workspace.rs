//! What a window may touch: the one file or the folder the person opened, nothing else. The interface only ever sends
//! paths relative to it, with `/`; here they become real paths, and whatever leads outside is refused, by `..`, by an
//! absolute path or by a symbolic link.
use crate::error::{At, Code, Fail, Result};
use std::fs;
use std::path::{Path, PathBuf};

/// Entries of a folder that are listed at most; beyond that the interface says that some are missing.
pub const MAX_ENTRIES: usize = 10_000;

/// Folders with thousands of files that are never docs. Names with a leading dot are hidden anyway.
const SKIPPED: [&str; 5] = ["node_modules", "__pycache__", "venv", "$RECYCLE.BIN", "System Volume Information"];

/// Hidden from the list, from reading and from writing: a page can so never reach .git/hooks or .ssh.
pub fn hidden(name: &str) -> bool {
    (name.starts_with('.') && name != ".github") || SKIPPED.contains(&name)
}

/// Files shown inside a page that lies next to them. Only these are given out when a single file is open.
pub fn shown_in_pages(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path);
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    name == "layout.json"
        || matches!(
            ext.as_str(),
            "viz"
                | "png"
                | "jpg"
                | "jpeg"
                | "gif"
                | "webp"
                | "avif"
                | "svg"
                | "bmp"
                | "ico"
                | "mp4"
                | "webm"
                | "mov"
                | "m4v"
                | "ogv"
                | "mp3"
                | "wav"
                | "ogg"
                | "oga"
                | "opus"
                | "m4a"
                | "flac"
                | "aac"
                | "pdf"
        )
}

#[derive(Debug, Clone)]
pub struct Workspace {
    /// Canonical folder; for a single file the folder it lies in.
    pub root: PathBuf,
    /// Name of the only file, or None for a whole folder.
    pub only: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    pub path: String,
    pub dir: bool,
    pub size: u64,
}

impl Workspace {
    /// A single file. A symbolic link is followed: the file it points to is opened and saved, the link stays.
    pub fn file(path: &Path) -> Result<Self> {
        let shown = path.display().to_string();
        let real = dunce::canonicalize(path).at(&shown)?;
        if !real.is_file() {
            return Err(Fail::new(Code::NotFound, shown));
        }
        let name = real.file_name().and_then(|n| n.to_str()).ok_or_else(|| Fail::new(Code::Outside, &shown).detail(crate::messages::text("nativeBadName")))?;
        Ok(Workspace { root: real.parent().unwrap_or(Path::new("/")).to_path_buf(), only: Some(name.to_string()) })
    }

    pub fn folder(path: &Path) -> Result<Self> {
        let shown = path.display().to_string();
        let real = dunce::canonicalize(path).at(&shown)?;
        if !real.is_dir() {
            return Err(Fail::new(Code::NotFound, shown));
        }
        Ok(Workspace { root: real, only: None })
    }

    /// The path the person opened: of the file or of the folder.
    pub fn target(&self) -> PathBuf {
        match &self.only {
            Some(name) => self.root.join(name),
            None => self.root.clone(),
        }
    }

    pub fn is_only(&self, rel: &str) -> bool {
        self.only.as_deref() == Some(rel)
    }

    /// The parts of a relative path, checked without looking at the disk.
    fn parts<'a>(&self, rel: &'a str) -> Result<Vec<&'a str>> {
        if self.is_only(rel) {
            return Ok(vec![rel]);
        }
        let parts: Vec<&str> = rel.split('/').collect();
        let bad = |p: &&str| {
            p.is_empty()
                || *p == "."
                || *p == ".."
                || p.contains('\0')
                || hidden(p)
                || (cfg!(windows) && (p.contains(['\\', ':', '<', '>', '"', '|', '?', '*']) || p.ends_with(['.', ' '])))
        };
        if parts.iter().any(bad) { Err(Fail::new(Code::Outside, rel)) } else { Ok(parts) }
    }

    /// `real` is canonical: is it inside and not in a hidden folder?
    fn inside(&self, rel: &str, real: PathBuf) -> Result<PathBuf> {
        let ok = match real.strip_prefix(&self.root) {
            Ok(rest) => {
                self.only.as_deref().is_some_and(|o| rest == Path::new(o)) || rest.components().all(|c| c.as_os_str().to_str().is_some_and(|n| !hidden(n)))
            }
            Err(_) => false,
        };
        if ok { Ok(real) } else { Err(Fail::new(Code::Outside, rel)) }
    }

    /// An existing file or folder, links followed.
    pub fn existing(&self, rel: &str) -> Result<PathBuf> {
        let parts = self.parts(rel)?;
        if self.only.is_some() && !self.is_only(rel) && !shown_in_pages(rel) {
            return Err(Fail::new(Code::NotAllowed, rel));
        }
        let path = parts.iter().fold(self.root.clone(), |p, part| p.join(part));
        self.inside(rel, dunce::canonicalize(path).at(rel)?)
    }

    /// The entry itself, for creating, renaming and deleting: links in its folder are followed, a link with this name is
    /// not. Neither the entry nor its folder has to exist.
    pub fn entry(&self, rel: &str) -> Result<PathBuf> {
        let parts = self.parts(rel)?;
        if self.only.is_some() && !self.is_only(rel) {
            return Err(Fail::new(Code::NotAllowed, rel));
        }
        let (name, folders) = parts.split_last().expect("a path has at least one part");
        let mut at = self.root.clone();
        let mut there = true;
        for part in folders {
            let next = at.join(part);
            // symlink_metadata: a link into nowhere exists too and must not be taken for free
            if there && fs::symlink_metadata(&next).is_ok() {
                at = self.inside(rel, dunce::canonicalize(&next).at(rel)?)?;
            } else {
                there = false;
                at = next;
            }
        }
        Ok(at.join(name))
    }

    /// Where the text of a file goes: a link is followed (it stays and its target changes), otherwise as `entry`.
    pub fn for_writing(&self, rel: &str) -> Result<PathBuf> {
        let entry = self.entry(rel)?;
        if fs::symlink_metadata(&entry).is_ok() { self.inside(rel, dunce::canonicalize(&entry).at(rel)?) } else { Ok(entry) }
    }

    /// Relative path of something the watcher reports, None if it is outside or hidden.
    pub fn relative(&self, path: &Path) -> Option<String> {
        let rest = path.strip_prefix(&self.root).ok()?;
        let parts: Option<Vec<&str>> = rest.components().map(|c| c.as_os_str().to_str()).collect();
        let parts = parts?;
        let rel = parts.join("/");
        if parts.is_empty() || self.is_only(&rel) || !parts.iter().any(|p| hidden(p)) { Some(rel) } else { None }
    }

    /// The path on disk of a listed path, without any check: only for paths from `list` and `relative`.
    pub fn disk(&self, rel: &str) -> PathBuf {
        if rel.is_empty() { self.root.clone() } else { rel.split('/').fold(self.root.clone(), |p, part| p.join(part)) }
    }

    /// What is at `rel` now, as the list shows it: links only to files inside, no links to folders (they could lead in circles).
    pub fn look(&self, rel: &str) -> Option<(bool, fs::Metadata)> {
        let path = self.disk(rel);
        let meta = fs::symlink_metadata(&path).ok()?;
        if meta.is_symlink() {
            let real = self.inside(rel, dunce::canonicalize(&path).ok()?).ok()?;
            let meta = fs::metadata(real).ok()?;
            return meta.is_file().then_some((false, meta));
        }
        (meta.is_dir() || meta.is_file()).then(|| (meta.is_dir(), meta))
    }

    /// Everything below `rel` ("" for the whole folder), level by level, so that a limit cuts off the deepest folders.
    /// The second value: there are more than `max` entries.
    pub fn walk(&self, rel: &str, max: usize) -> (Vec<(Found, fs::Metadata)>, bool) {
        let mut out = Vec::new();
        let mut queue = std::collections::VecDeque::from([rel.to_string()]);
        while let Some(dir) = queue.pop_front() {
            let path = self.disk(&dir);
            // A folder without permission is shown empty
            let Ok(entries) = fs::read_dir(&path) else {
                continue;
            };
            let mut names: Vec<String> = entries.flatten().filter_map(|e| e.file_name().into_string().ok()).filter(|n| !hidden(n)).collect();
            names.sort();
            // Build output and caches mark themselves with this file (https://bford.info/cachedir/)
            if !dir.is_empty() && names.iter().any(|n| n == "CACHEDIR.TAG") {
                continue;
            }
            for name in names {
                let rel = if dir.is_empty() { name } else { format!("{dir}/{name}") };
                let Some((is_dir, meta)) = self.look(&rel) else {
                    continue;
                };
                if out.len() >= max {
                    return (out, true);
                }
                if is_dir {
                    queue.push_back(rel.clone());
                }
                out.push((Found { path: rel, dir: is_dir, size: if is_dir { 0 } else { meta.len() } }, meta));
            }
        }
        (out, false)
    }
}
