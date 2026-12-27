//! Several changes as one step (Backend.apply): a rename together with the pages whose links follow it, or several files
//! deleted at once. If one fails, what was done before is taken back, and the folder is as it was.
use crate::busy;
use crate::error::{At, Code, Fail, Result};
use crate::workspace::Workspace;
use crate::write::{self, Base, Written, hex};
use serde::Deserialize;
use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Change {
    Rename { from: String, to: String },
    Remove { path: String },
    Write { path: String, text: String, version: Option<String> },
}

/// How to take back what was done.
enum Undo {
    Rename {
        from: PathBuf,
        to: PathBuf,
    },
    /// The bytes before, None if the file is new.
    Write {
        path: PathBuf,
        before: Option<Vec<u8>>,
        now: write::Hash,
    },
    /// A folder that was created on the way; removed only if empty.
    Folder(PathBuf),
}

/// Moves to the trash; exchangeable for tests.
pub type Trash<'a> = &'a dyn Fn(&[PathBuf]) -> std::result::Result<(), String>;

pub fn system_trash(paths: &[PathBuf]) -> std::result::Result<(), String> {
    #[cfg_attr(not(target_os = "macos"), allow(unused_mut))]
    let mut trash = trash::TrashContext::new();
    // The default there asks the Finder to do it, which needs the permission to control other programs
    #[cfg(target_os = "macos")]
    trash::macos::TrashContextExtMacos::set_delete_method(&mut trash, trash::macos::DeleteMethod::NsFileManager);
    trash.delete_all(paths).map_err(|e| e.to_string())
}

/// Renames without ever replacing something. On a file system that ignores case, `a.md` → `A.md` is the same file.
pub fn rename(from: &Path, to: &Path, rel: &str) -> Result<()> {
    let taken = fs::symlink_metadata(to).is_ok() && dunce::canonicalize(from).ok() != dunce::canonicalize(to).ok();
    if taken {
        return Err(Fail::new(Code::Exists, rel));
    }
    #[cfg(target_os = "linux")]
    {
        use rustix::fs::{CWD, RenameFlags, renameat_with};
        match renameat_with(CWD, from, CWD, to, RenameFlags::NOREPLACE) {
            Ok(()) => return Ok(()),
            // Not every file system knows the flag
            Err(rustix::io::Errno::INVAL | rustix::io::Errno::NOSYS | rustix::io::Errno::NOTSUP) => {}
            Err(e) => return Err(Fail::io(rel, e.into())),
        }
    }
    fs::rename(from, to).at(rel)
}

/// Creates the missing folders above `path` and notes each one.
fn make_parents(path: &Path, rel: &str, undo: &mut Vec<Undo>) -> Result<()> {
    let mut missing = Vec::new();
    let mut at = path.parent();
    while let Some(p) = at.filter(|p| !p.exists()) {
        missing.push(p.to_path_buf());
        at = p.parent();
    }
    for p in missing.into_iter().rev() {
        fs::create_dir(&p).at(rel)?;
        undo.push(Undo::Folder(p));
    }
    Ok(())
}

/// Returns the new version of every written file.
pub fn apply(ws: &Workspace, changes: &[Change], trash: Trash) -> Result<BTreeMap<String, String>> {
    // Everything it touches, in one step. A path that is not possible ends in an error below.
    let touched: Vec<PathBuf> = changes
        .iter()
        .flat_map(|c| match c {
            Change::Rename { from, to } => vec![ws.entry(from), ws.entry(to)],
            Change::Remove { path } => vec![ws.entry(path)],
            Change::Write { path, .. } => vec![ws.entry(path), ws.for_writing(path)],
        })
        .flatten()
        .collect();
    let _busy = busy::hold(touched.iter().map(PathBuf::as_path));
    let mut undo = Vec::new();
    let done = run(ws, changes, trash, &mut undo);
    if done.is_err() {
        for u in undo.into_iter().rev() {
            // Best effort: one step that cannot be taken back does not stop the others
            if let Err(e) = take_back(u) {
                eprintln!("dyadox-desktop: rollback: {e}");
            }
        }
    }
    done
}

fn run(ws: &Workspace, changes: &[Change], trash: Trash, undo: &mut Vec<Undo>) -> Result<BTreeMap<String, String>> {
    let mut versions = BTreeMap::new();
    // Deleting comes last, because the trash cannot be taken back everywhere. If a later change needs the name, the
    // entry steps aside under a hidden name until then.
    let mut removals: Vec<(PathBuf, PathBuf, &str)> = Vec::new();
    for (i, change) in changes.iter().enumerate() {
        match change {
            Change::Rename { from, to } => {
                let (a, b) = (ws.entry(from)?, ws.entry(to)?);
                if fs::symlink_metadata(&a).is_err() {
                    return Err(Fail::new(Code::NotFound, from));
                }
                if b.starts_with(&a) && a != b {
                    return Err(Fail::new(Code::Exists, to)); // a folder into itself
                }
                make_parents(&b, to, undo)?;
                rename(&a, &b, to)?;
                undo.push(Undo::Rename { from: a, to: b });
            }
            Change::Write { path, text, version } => {
                let p = ws.for_writing(path)?;
                make_parents(&p, path, undo)?;
                let before = write::read_if_exists(&p).at(path)?;
                let base = match version {
                    Some(v) => Base::Version(write::unhex(v).ok_or_else(|| Fail::new(Code::Conflict, path))?),
                    None => Base::New,
                };
                match write::write_held(&p, text.as_bytes(), base, path, &|| false)? {
                    Written::Done(now) => {
                        versions.insert(path.clone(), hex(&now));
                        undo.push(Undo::Write { path: p, before, now });
                    }
                    Written::Conflict(_) => return Err(Fail::new(Code::Conflict, path)),
                }
            }
            Change::Remove { path } => {
                let p = ws.entry(path)?;
                if fs::symlink_metadata(&p).is_err() {
                    return Err(Fail::new(Code::NotFound, path));
                }
                let needed = changes[i + 1..].iter().any(|c| match c {
                    Change::Rename { to, .. } | Change::Write { path: to, .. } => to == path || to.starts_with(&format!("{path}/")),
                    Change::Remove { .. } => false,
                });
                let at = if needed { step_aside(&p, path, undo)? } else { p.clone() };
                removals.push((p, at, path));
            }
        }
    }
    // Back under its name if that is free, so that the trash can put it back to the right place
    let mut gone = Vec::new();
    for (home, at, rel) in &removals {
        if at != home && fs::symlink_metadata(home).is_err() {
            rename(at, home, rel)?;
            undo.push(Undo::Rename { from: at.clone(), to: home.clone() });
            gone.push(home.clone());
        } else {
            gone.push(at.clone());
        }
    }
    if !gone.is_empty() {
        let rel = removals.first().map(|r| r.2).unwrap_or_default();
        trash(&gone).map_err(|e| {
            let gone = gone.iter().filter(|p| fs::symlink_metadata(p).is_err()).count();
            // Some may be in the trash already. They are safe there and can be put back from it.
            Fail::new(Code::Trash, rel).detail(if gone > 0 { format!("{e} ({gone} already in the trash)") } else { e })
        })?;
    }
    Ok(versions)
}

fn step_aside(p: &Path, rel: &str, undo: &mut Vec<Undo>) -> Result<PathBuf> {
    let name = p.file_name().unwrap_or_default().to_string_lossy();
    let aside = (0..100)
        .map(|n| p.with_file_name(format!(".dyadox-{}-{n}-{name}", std::process::id())))
        .find(|a| fs::symlink_metadata(a).is_err())
        .ok_or_else(|| Fail::new(Code::Io, rel))?;
    rename(p, &aside, rel)?;
    undo.push(Undo::Rename { from: p.to_path_buf(), to: aside.clone() });
    Ok(aside)
}

fn take_back(u: Undo) -> io::Result<()> {
    match u {
        Undo::Rename { from, to } => fs::rename(to, from),
        Undo::Write { path, before: Some(bytes), now } => {
            // Someone else's change after ours is not thrown away
            match write::write_held(&path, &bytes, Base::Version(now), "", &|| false) {
                Ok(Written::Done(_)) => Ok(()),
                other => Err(io::Error::other(format!("{}: {other:?}", path.display()))),
            }
        }
        Undo::Write { path, before: None, now } => {
            if write::read_if_exists(&path)?.is_some_and(|b| write::hash(&b) == now) {
                fs::remove_file(path)
            } else {
                Ok(())
            }
        }
        Undo::Folder(path) => fs::remove_dir(path),
    }
}
