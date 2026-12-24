//! Writing a text file so that nothing is lost: compared with the version it is based on, whole or not at all, and with
//! its permissions, owner and extended attributes as before.
use crate::error::{At, Code, Fail, Result};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read, Seek, Write};
use std::path::Path;
use std::sync::{Mutex, MutexGuard};

/// Version of a content, the same as `contentVersion` in local/textFormat.ts.
pub type Hash = [u8; 32];

pub fn hash(bytes: &[u8]) -> Hash {
    Sha256::digest(bytes).into()
}

pub fn hex(h: &Hash) -> String {
    h.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn unhex(s: &str) -> Option<Hash> {
    let mut out = [0; 32];
    if s.len() != 64 || !s.is_ascii() {
        return None;
    }
    for (i, o) in out.iter_mut().enumerate() {
        *o = u8::from_str_radix(&s[2 * i..2 * i + 2], 16).ok()?;
    }
    Some(out)
}

/// What the new text is based on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Base {
    /// The file must not exist yet.
    New,
    Version(Hash),
}

#[derive(Debug, PartialEq, Eq)]
pub enum Written {
    Done(Hash),
    /// The version that is there now, None if the file is gone.
    Conflict(Option<Hash>),
}

/// One write at a time in the whole app: two windows on the same file cannot come between comparing and writing.
static WRITING: Mutex<()> = Mutex::new(());

pub fn writing() -> MutexGuard<'static, ()> {
    WRITING.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn read_if_exists(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::read(path) {
        Ok(b) => Ok(Some(b)),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

/// May this person change the content of the file?
pub fn writable(path: &Path) -> bool {
    #[cfg(unix)]
    return rustix::fs::access(path, rustix::fs::Access::WRITE_OK).is_ok();
    #[cfg(not(unix))]
    return fs::metadata(path).is_ok_and(|m| !m.permissions().readonly());
}

/// Writes `bytes` if the file is still at `base`. The file is replaced by renaming a finished one over it, so whoever reads it
/// meanwhile, and whoever turns off the computer, gets the old or the new text, never half of it. `rel` is only for messages.
pub fn write(path: &Path, bytes: &[u8], base: Base, rel: &str) -> Result<Written> {
    let _one = writing();
    write_locked(path, bytes, base, rel)
}

/// As `write`, for a caller that already holds `writing()`.
pub fn write_locked(path: &Path, bytes: &[u8], base: Base, rel: &str) -> Result<Written> {
    let dir = path.parent().ok_or_else(|| Fail::new(Code::Outside, rel))?;
    let Base::Version(version) = base else {
        fs::create_dir_all(dir).at(rel)?;
        return create(path, dir, bytes, rel);
    };
    let Some(old) = read_if_exists(path).at(rel)? else {
        return Ok(Written::Conflict(None));
    };
    if hash(&old) != version {
        return Ok(Written::Conflict(Some(hash(&old))));
    }
    if old == bytes {
        return Ok(Written::Done(version));
    }
    if !writable(path) {
        return Err(Fail::new(Code::ReadOnly, rel));
    }
    match prepare(path, dir, bytes) {
        Ok(temp) => {
            // The new file is finished and on disk. Compared again right before the rename, so that only this moment is left
            // for a change by another program to go unnoticed.
            match read_if_exists(path).at(rel)? {
                Some(now) if hash(&now) == version => {}
                now => return Ok(Written::Conflict(now.map(|b| hash(&b)))),
            }
            replace(temp, path).at(rel)?;
            sync_dir(dir);
        }
        // Renaming would lose something: hard links, an owner that cannot be set, or the folder takes no new file
        Err(_) => overwrite(path, bytes, &old).at(rel)?,
    }
    Ok(Written::Done(hash(bytes)))
}

/// Hidden, so neither the list nor the watcher sees it. It lies in the folder of the file, because a rename only
/// replaces a file on the same file system.
fn temp_name() -> tempfile::Builder<'static, 'static> {
    let mut b = tempfile::Builder::new();
    b.prefix(".dyadox-").suffix(".tmp");
    b
}

/// A new file; it appears complete under its name or not at all.
fn create(path: &Path, dir: &Path, bytes: &[u8], rel: &str) -> Result<Written> {
    #[cfg_attr(not(unix), allow(unused_mut))]
    let mut builder = temp_name();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // As any new file: the system takes away what the umask says
        builder.permissions(fs::Permissions::from_mode(0o666));
    }
    let mut temp = builder.tempfile_in(dir).at(rel)?;
    temp.write_all(bytes).at(rel)?;
    temp.as_file().sync_all().at(rel)?;
    match temp.persist_noclobber(path) {
        Ok(_) => {
            sync_dir(dir);
            Ok(Written::Done(hash(bytes)))
        }
        Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => Ok(Written::Conflict(read_if_exists(path).at(rel)?.map(|b| hash(&b)))),
        Err(e) => Err(Fail::io(rel, e.error)),
    }
}

/// The finished new file next to the old one, with the same permissions, owner and attributes. Fails if they cannot be kept.
fn prepare(path: &Path, dir: &Path, bytes: &[u8]) -> io::Result<tempfile::NamedTempFile> {
    let old = File::open(path)?;
    let mut temp = temp_name().tempfile_in(dir)?;
    temp.write_all(bytes)?;
    keep_attributes(&old, temp.as_file())?;
    temp.as_file().sync_all()?;
    Ok(temp)
}

#[cfg(unix)]
fn keep_attributes(old: &File, new: &File) -> io::Result<()> {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};
    let (was, is) = (old.metadata()?, new.metadata()?);
    if was.nlink() > 1 {
        return Err(io::Error::other("hard links"));
    }
    if (was.uid(), was.gid()) != (is.uid(), is.gid()) {
        let (uid, gid) = (rustix::fs::Uid::from_raw(was.uid()), rustix::fs::Gid::from_raw(was.gid()));
        rustix::fs::fchown(new, Some(uid), Some(gid))?;
    }
    new.set_permissions(fs::Permissions::from_mode(was.mode() & 0o7777))?;
    // Tags of the file manager and access lists. A file system without them is fine.
    let mut names = vec![0; 64 * 1024];
    let len = rustix::fs::flistxattr(old, &mut names).unwrap_or(0);
    for name in names[..len].split(|b| *b == 0).filter(|n| !n.is_empty()) {
        let mut value = vec![0; 64 * 1024];
        if let Ok(n) = rustix::fs::fgetxattr(old, name, &mut value) {
            let _ = rustix::fs::fsetxattr(new, name, &value[..n], rustix::fs::XattrFlags::empty());
        }
    }
    Ok(())
}

#[cfg(not(unix))]
fn keep_attributes(_old: &File, _new: &File) -> io::Result<()> {
    Ok(()) // ReplaceFileW keeps them (see replace)
}

#[cfg(not(windows))]
fn replace(temp: tempfile::NamedTempFile, path: &Path) -> io::Result<()> {
    temp.persist(path).map(|_| ()).map_err(|e| e.error)
}

/// ReplaceFileW keeps the access list, the attributes and the creation time of the file it replaces, a rename does not.
#[cfg(windows)]
fn replace(temp: tempfile::NamedTempFile, path: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{REPLACEFILE_IGNORE_MERGE_ERRORS, ReplaceFileW};
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<u16>>();
    let temp = temp.into_temp_path(); // closes the file: an open one cannot be moved
    let (to, from) = (wide(path), wide(&temp));
    // SAFETY: both are paths ending in 0 that live until the call returns; the unused pointers may be null
    let ok = unsafe { ReplaceFileW(to.as_ptr(), from.as_ptr(), std::ptr::null(), REPLACEFILE_IGNORE_MERGE_ERRORS, std::ptr::null(), std::ptr::null()) };
    // On failure the temporary file is removed when `temp` goes; after success there is nothing left of it
    if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
}

/// Writes into the existing file, for the rare case that it cannot be replaced. If that fails halfway (disk full), the
/// old text is written back as far as possible.
fn overwrite(path: &Path, bytes: &[u8], old: &[u8]) -> io::Result<()> {
    fn fill(f: &mut File, bytes: &[u8]) -> io::Result<()> {
        f.rewind()?;
        f.write_all(bytes)?;
        f.set_len(bytes.len() as u64)?;
        f.sync_all()
    }
    let mut f = fs::OpenOptions::new().write(true).open(path)?;
    fill(&mut f, bytes).inspect_err(|_| {
        let _ = fill(&mut f, old);
    })
}

/// The rename itself must survive a power cut too, for that the folder is synced (not possible and not needed on Windows).
fn sync_dir(dir: &Path) {
    #[cfg(unix)]
    let _ = File::open(dir).and_then(|d| d.sync_all());
    #[cfg(not(unix))]
    let _ = dir;
}

/// An image or attachment: replaced as a whole without comparing (Backend.writeRaw).
pub fn write_raw(path: &Path, bytes: &[u8], rel: &str) -> Result<()> {
    let _one = writing();
    let base = match read_if_exists(path).at(rel)? {
        Some(now) => Base::Version(hash(&now)),
        None => Base::New,
    };
    match write_locked(path, bytes, base, rel)? {
        Written::Done(_) => Ok(()),
        Written::Conflict(_) => Err(Fail::new(Code::Conflict, rel)),
    }
}

/// Content and state of a file that belong together: read through one handle.
pub fn read_with_meta(path: &Path, max: u64, rel: &str) -> Result<(Vec<u8>, fs::Metadata)> {
    let mut f = File::open(path).at(rel)?;
    let size = f.metadata().at(rel)?.len();
    if size > max {
        return Err(Fail::new(Code::TooLarge, rel));
    }
    let mut bytes = Vec::with_capacity(size as usize);
    f.read_to_end(&mut bytes).at(rel)?;
    let meta = f.metadata().at(rel)?;
    Ok((bytes, meta))
}
