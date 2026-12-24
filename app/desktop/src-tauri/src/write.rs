//! Writing a text file so that nothing is lost: compared with the version it is based on, replaced as a whole wherever the
//! file can be replaced, and with its permissions, owner and extended attributes as before.
use crate::busy::{self, Unfinished};
use crate::error::{At, Code, Fail, Result};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read, Seek, Write};
use std::path::Path;
use std::time::{Duration, SystemTime};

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
/// meanwhile, and whoever turns off the computer, gets the old or the new text, never half of it. The exception is a file
/// that cannot be replaced (see `Unfit`): it is changed in place. `rel` is only for messages.
pub fn write(path: &Path, bytes: &[u8], base: Base, rel: &str) -> Result<Written> {
    write_unless(path, bytes, base, rel, &|| false)
}

/// As `write`. `dropped` is asked right before the file would change: if the person has given up the text by then, nothing
/// is written.
pub fn write_unless(path: &Path, bytes: &[u8], base: Base, rel: &str, dropped: &dyn Fn() -> bool) -> Result<Written> {
    let _busy = busy::hold([path]);
    write_held(path, bytes, base, rel, dropped)
}

/// As `write_unless`, for a caller that already holds the path (busy.rs).
pub fn write_held(path: &Path, bytes: &[u8], base: Base, rel: &str, dropped: &dyn Fn() -> bool) -> Result<Written> {
    let dir = path.parent().ok_or_else(|| Fail::new(Code::Outside, rel))?;
    let Base::Version(version) = base else {
        fs::create_dir_all(dir).at(rel)?;
        return create(path, dir, bytes, rel, dropped);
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
    // Right before the file changes it is compared again, so that only this moment is left for a change by another program
    // to go unnoticed.
    let still = || -> Result<Option<Written>> {
        if dropped() {
            return Err(Fail::new(Code::Dropped, rel));
        }
        let now = read_if_exists(path).at(rel)?.map(|b| hash(&b));
        Ok(if now == Some(version) { None } else { Some(Written::Conflict(now)) })
    };
    match prepare(path, dir, bytes) {
        Ok((temp, _unfinished)) => {
            // The new file is finished and on disk
            let temp = temp.into_temp_path(); // closed: Windows does not move an open file
            let mut waits = BUSY.iter();
            loop {
                if let Some(conflict) = still()? {
                    return Ok(conflict);
                }
                match (replace(&temp, path), waits.next()) {
                    (Ok(()), _) => break,
                    (Err(e), Some(wait)) if is_busy(&e) => std::thread::sleep(Duration::from_millis(*wait)),
                    (Err(e), _) => return Err(Fail::io(rel, e)),
                }
            }
            sync_dir(dir);
        }
        Err(NotPrepared::Unfit(_)) => {
            if let Some(conflict) = still()? {
                return Ok(conflict);
            }
            overwrite(path, bytes, &old).at(rel)?;
        }
        // Everything else, above all a full disk, is an error: nothing has touched the file yet
        Err(NotPrepared::Failed(e)) => return Err(Fail::io(rel, e)),
    }
    Ok(Written::Done(hash(bytes)))
}

/// Why there is no finished new file.
#[derive(Debug)]
enum NotPrepared {
    /// Replacing this file would lose something, or is not possible at all. Only then it is written in place.
    #[allow(dead_code)] // the reason is for whoever reads the code, and for the tests
    Unfit(Unfit),
    Failed(io::Error),
}

#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(not(unix), allow(dead_code))]
enum Unfit {
    /// It has several names, which would show different texts afterwards.
    HardLinks,
    /// It belongs to somebody else, and the new one cannot be given to them.
    Owner,
    /// Its folder takes no new file.
    Folder,
}

impl From<io::Error> for NotPrepared {
    fn from(e: io::Error) -> Self {
        NotPrepared::Failed(e)
    }
}

/// Milliseconds to wait before each further try while another program has the file open (virus scanner, search index).
const BUSY: [u64; 6] = [20, 40, 80, 160, 250, 400];

/// Only on Windows an open file is in the way.
fn is_busy(e: &io::Error) -> bool {
    // ERROR_ACCESS_DENIED, SHARING_VIOLATION, LOCK_VIOLATION, UNABLE_TO_REMOVE_REPLACED,
    // UNABLE_TO_MOVE_REPLACEMENT (both, see replace_with_backup), USER_MAPPED_FILE
    cfg!(windows) && matches!(e.raw_os_error(), Some(5 | 32 | 33 | 1175 | 1176 | 1177 | 1224))
}

/// Hidden, so neither the list nor the watcher sees it. It lies in the folder of the file, because a rename only
/// replaces a file on the same file system.
fn temp_name() -> tempfile::Builder<'static, 'static> {
    let mut b = tempfile::Builder::new();
    b.prefix(".dyadox-").suffix(".tmp");
    b
}

/// What a crash or a power cut left behind is removed after this time. Until then somebody may still be writing it, perhaps
/// on another computer, or want to look into it.
const FORGOTTEN: Duration = Duration::from_secs(24 * 60 * 60);

/// Exactly the names of `temp_name`, nothing that only looks similar.
fn is_temp_name(name: &str) -> bool {
    name.strip_prefix(".dyadox-").and_then(|n| n.strip_suffix(".tmp")).is_some_and(|n| n.len() == 6 && n.bytes().all(|b| b.is_ascii_alphanumeric()))
}

/// Removes own temporary files in `dir` that nobody finished (`FORGOTTEN`). Only plain files of the same person.
pub fn sweep(dir: &Path, now: SystemTime) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten().filter(|e| e.file_name().to_str().is_some_and(is_temp_name)) {
        // Of the entry itself, a link is not followed
        let Ok(meta) = entry.metadata() else { continue };
        #[cfg(unix)]
        let own = std::os::unix::fs::MetadataExt::uid(&meta) == rustix::process::getuid().as_raw();
        #[cfg(not(unix))]
        let own = true;
        let old = meta.modified().is_ok_and(|m| now.duration_since(m).is_ok_and(|age| age > FORGOTTEN));
        if meta.is_file() && own && old {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// A new file; it appears complete under its name or not at all.
fn create(path: &Path, dir: &Path, bytes: &[u8], rel: &str, dropped: &dyn Fn() -> bool) -> Result<Written> {
    #[cfg_attr(not(unix), allow(unused_mut))]
    let mut builder = temp_name();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // As any new file: the system takes away what the umask says
        builder.permissions(fs::Permissions::from_mode(0o666));
    }
    let mut temp = builder.tempfile_in(dir).at(rel)?;
    let _unfinished = Unfinished::new(temp.path());
    temp.write_all(bytes).at(rel)?;
    temp.as_file().sync_all().at(rel)?;
    if dropped() {
        return Err(Fail::new(Code::Dropped, rel));
    }
    match temp.persist_noclobber(path) {
        Ok(_) => {
            sync_dir(dir);
            Ok(Written::Done(hash(bytes)))
        }
        Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => Ok(Written::Conflict(read_if_exists(path).at(rel)?.map(|b| hash(&b)))),
        Err(e) => Err(Fail::io(rel, e.error)),
    }
}

/// The finished new file next to the old one, with the same permissions, owner and attributes.
fn prepare(path: &Path, dir: &Path, bytes: &[u8]) -> std::result::Result<(tempfile::NamedTempFile, Unfinished), NotPrepared> {
    let old = File::open(path)?;
    #[cfg(unix)]
    if std::os::unix::fs::MetadataExt::nlink(&old.metadata()?) > 1 {
        return Err(NotPrepared::Unfit(Unfit::HardLinks));
    }
    let mut temp = temp_name().tempfile_in(dir).map_err(|e| match e.kind() {
        io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => NotPrepared::Unfit(Unfit::Folder),
        _ => NotPrepared::Failed(e),
    })?;
    let unfinished = Unfinished::new(temp.path());
    temp.write_all(bytes)?;
    keep_attributes(&old, temp.as_file())?;
    temp.as_file().sync_all()?;
    Ok((temp, unfinished))
}

#[cfg(unix)]
fn keep_attributes(old: &File, new: &File) -> std::result::Result<(), NotPrepared> {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};
    let (was, is) = (old.metadata()?, new.metadata()?);
    if (was.uid(), was.gid()) != (is.uid(), is.gid()) {
        let (uid, gid) = (rustix::fs::Uid::from_raw(was.uid()), rustix::fs::Gid::from_raw(was.gid()));
        // Also refused by file systems without owners; the file keeps its own if it is written in place
        rustix::fs::fchown(new, Some(uid), Some(gid)).map_err(|_| NotPrepared::Unfit(Unfit::Owner))?;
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
fn keep_attributes(_old: &File, _new: &File) -> std::result::Result<(), NotPrepared> {
    Ok(()) // ReplaceFileW keeps them (see replace)
}

/// Puts the finished file in the place of the old one.
#[cfg(not(windows))]
fn replace(temp: &Path, path: &Path) -> io::Result<()> {
    fs::rename(temp, path)
}

/// ReplaceFileW keeps the access list, the attributes and the creation time of the file it replaces, a rename does not.
#[cfg(windows)]
fn replace(temp: &Path, path: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{REPLACEFILE_IGNORE_MERGE_ERRORS, ReplaceFileW};
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<u16>>();
    replace_with_backup(temp, path, |temp, path, backup| {
        let (to, from, aside) = (wide(path), wide(temp), wide(backup));
        // SAFETY: all are paths ending in 0 that live until the call returns; the unused pointers may be null
        let ok = unsafe { ReplaceFileW(to.as_ptr(), from.as_ptr(), aside.as_ptr(), REPLACEFILE_IGNORE_MERGE_ERRORS, std::ptr::null(), std::ptr::null()) };
        if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
    })
}

/// ReplaceFileW moves the old file away and then the new one into its place; if it fails between the two (errors 1176 and
/// 1177), nothing is left under the name. Therefore it gets a name for the old file, and what it left is put in order here:
/// afterwards the file has the old or the new text under its own name. Apart from Windows only for tests.
#[cfg(any(windows, test))]
fn replace_with_backup(temp: &Path, path: &Path, call: impl FnOnce(&Path, &Path, &Path) -> io::Result<()>) -> io::Result<()> {
    let mut backup = temp.as_os_str().to_owned();
    backup.push(".old");
    let backup = Path::new(&backup);
    let done = call(temp, path, backup);
    let there = |p: &Path| fs::symlink_metadata(p).is_ok();
    if !there(path) {
        // The old file goes back, or the new one takes the name after all
        let back = if there(backup) { fs::rename(backup, path) } else { Err(io::ErrorKind::NotFound.into()) };
        if back.is_err() && fs::rename(temp, path).is_err() && there(backup) {
            return Err(io::Error::other(format!("the previous text is in {}", backup.display())));
        }
        if back.is_ok() {
            return done.and(Err(io::Error::other("the file could not be replaced")));
        }
    }
    // The name is taken: by the new text, or still by the old one if nothing was moved
    if there(backup) {
        let _ = fs::remove_file(backup);
    }
    if there(temp) { done } else { Ok(()) }
}

/// Writes into the existing file, for the rare case that it cannot be replaced (`Unfit`). The space is reserved before the
/// first byte changes, so a full disk is an error that leaves the file alone. If it fails halfway all the same, the old
/// text is written back as far as possible. Whoever reads the file meanwhile, or a power cut, can catch half of it.
fn overwrite(path: &Path, bytes: &[u8], old: &[u8]) -> io::Result<()> {
    fn fill(f: &mut File, bytes: &[u8]) -> io::Result<()> {
        f.rewind()?;
        f.write_all(bytes)?;
        f.set_len(bytes.len() as u64)?;
        f.sync_all()
    }
    let mut f = fs::OpenOptions::new().write(true).open(path)?;
    if bytes.len() > old.len() {
        reserve(&f, bytes.len() as u64)?;
    }
    fill(&mut f, bytes).inspect_err(|_| {
        let _ = fill(&mut f, old);
    })
}

/// Fails if there is no room for `len` bytes; the file itself stays as it is. A file system that cannot reserve says so
/// only while writing.
fn reserve(f: &File, len: u64) -> io::Result<()> {
    #[cfg(target_os = "linux")]
    match rustix::fs::fallocate(f, rustix::fs::FallocateFlags::KEEP_SIZE, 0, len) {
        Err(e) if matches!(e, rustix::io::Errno::NOSPC | rustix::io::Errno::DQUOT) => return Err(e.into()),
        _ => {}
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (f, len);
    Ok(())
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
    let _busy = busy::hold([path]);
    let base = match read_if_exists(path).at(rel)? {
        Some(now) => Base::Version(hash(&now)),
        None => Base::New,
    };
    match write_held(path, bytes, base, rel, &|| false)? {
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

#[cfg(test)]
mod tests {
    use super::*;

    /// What ReplaceFileW leaves behind in each case (documentation of the function), and what must be there afterwards.
    #[test]
    fn a_failed_replace_loses_neither_text() {
        type Call = fn(&Path, &Path, &Path) -> io::Result<()>;
        let code = |n| io::Error::from_raw_os_error(n);
        let cases: [(&str, Call, bool, &str); 6] = [
            ("done", |t, p, b| fs::rename(p, b).and(fs::rename(t, p)), true, "new"),
            ("1175: nothing moved", |_, _, _| Err(io::Error::from_raw_os_error(1175)), false, "old"),
            ("1176: nothing moved, as there is a backup name", |_, _, _| Err(io::Error::from_raw_os_error(1176)), false, "old"),
            ("1177: the old file is aside", |_, p, b| fs::rename(p, b).and(Err(io::Error::from_raw_os_error(1177))), false, "old"),
            ("1176 without a backup: only the new one is left", |_, p, _| fs::remove_file(p).and(Err(io::Error::from_raw_os_error(1176))), true, "new"),
            ("an error although all is done", |t, p, b| fs::rename(p, b).and(fs::rename(t, p)).and(Err(io::Error::from_raw_os_error(1177))), true, "new"),
        ];
        for (name, call, done, text) in cases {
            let dir = tempfile::tempdir().unwrap();
            let (temp, path) = (dir.path().join(".t.tmp"), dir.path().join("a.md"));
            fs::write(&temp, "new").unwrap();
            fs::write(&path, "old").unwrap();
            let result = replace_with_backup(&temp, &path, call);
            assert_eq!((result.is_ok(), fs::read_to_string(&path).unwrap().as_str()), (done, text), "{name}: {result:?}");
            let left: Vec<_> = fs::read_dir(dir.path()).unwrap().flatten().map(|e| e.file_name()).filter(|n| n != "a.md" && n != ".t.tmp").collect();
            assert!(left.is_empty(), "{name}: {left:?}");
        }
        assert_eq!(is_busy(&code(32)), cfg!(windows));
        assert!(!is_busy(&code(112)), "a full disk is not waited for");
    }

    #[cfg(unix)]
    #[test]
    fn only_three_reasons_write_in_place() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("a.md");
        fs::write(&path, "old").unwrap();
        assert!(prepare(&path, dir.path(), b"new").is_ok());
        assert!(matches!(prepare(&path, &dir.path().join("missing"), b"new"), Err(NotPrepared::Failed(_))));
        fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o555)).unwrap();
        assert!(matches!(prepare(&path, dir.path(), b"new"), Err(NotPrepared::Unfit(Unfit::Folder))));
        fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o755)).unwrap();
        fs::hard_link(&path, dir.path().join("b.md")).unwrap();
        assert!(matches!(prepare(&path, dir.path(), b"new"), Err(NotPrepared::Unfit(Unfit::HardLinks))));
    }
}
