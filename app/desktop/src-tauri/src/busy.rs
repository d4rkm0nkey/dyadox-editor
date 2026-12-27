//! Who writes where. Two windows on the same file must not come between comparing and writing, but a drive that hangs must
//! only stop what lies on it: so each write holds the paths it touches, not the whole app.
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex, MutexGuard};

static HELD: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
static FREE: Condvar = Condvar::new();

fn held() -> MutexGuard<'static, Vec<PathBuf>> {
    HELD.lock().unwrap_or_else(|e| e.into_inner())
}

/// Paths nobody else writes until this is dropped.
pub struct Busy(Vec<PathBuf>);

/// Waits until nobody writes to one of these paths, to something inside or to a folder around it, and takes them all in one
/// step. Whoever waits holds nothing and whoever holds asks for nothing more, so no two can wait for each other.
pub fn hold<'a>(paths: impl IntoIterator<Item = &'a Path>) -> Busy {
    // Where the case of a name does not matter, `A.md` is `a.md`; elsewhere two such files only wait for each other
    let mine: Vec<PathBuf> = paths.into_iter().map(|p| p.to_string_lossy().to_lowercase().into()).collect();
    let mut held =
        FREE.wait_while(held(), |held| held.iter().any(|h| mine.iter().any(|m| m.starts_with(h) || h.starts_with(m)))).unwrap_or_else(|e| e.into_inner());
    held.extend(mine.iter().cloned());
    Busy(mine)
}

impl Drop for Busy {
    fn drop(&mut self) {
        let mut held = held();
        for path in &self.0 {
            if let Some(i) = held.iter().position(|h| h == path) {
                held.swap_remove(i);
            }
        }
        FREE.notify_all();
    }
}

/// Files that are half written right now, to be removed if the app ends before they are finished.
static UNFINISHED: Mutex<BTreeSet<PathBuf>> = Mutex::new(BTreeSet::new());

fn unfinished() -> MutexGuard<'static, BTreeSet<PathBuf>> {
    UNFINISHED.lock().unwrap_or_else(|e| e.into_inner())
}

/// Notes a temporary file for as long as it exists.
pub struct Unfinished(PathBuf);

impl Unfinished {
    pub fn new(path: &Path) -> Self {
        unfinished().insert(path.to_path_buf());
        Unfinished(path.to_path_buf())
    }
}

impl Drop for Unfinished {
    fn drop(&mut self) {
        unfinished().remove(&self.0);
    }
}

/// The app ends: threads that still write end with it and cannot clean up themselves. A drive that hangs does not hold it.
pub fn clean_up() {
    let left: Vec<PathBuf> = unfinished().iter().cloned().collect();
    if left.is_empty() {
        return;
    }
    let (done, wait) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        for path in left {
            let _ = std::fs::remove_file(path);
        }
        let _ = done.send(());
    });
    let _ = wait.recv_timeout(std::time::Duration::from_secs(1));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;
    use std::time::Duration;

    #[test]
    fn a_write_that_hangs_stops_only_its_own_path() {
        let of = |p: &str| hold([Path::new("/busy").join(p).as_path()]);
        let hanging = of("drive/a.md");
        drop(of("other/a.md"));
        drop(of("drive/b.md"));
        let (send, got) = channel();
        std::thread::scope(|s| {
            for p in ["drive/a.md", "drive/A.md", "drive", "drive/a.md/x"] {
                let send = send.clone();
                s.spawn(move || {
                    let _busy = hold([Path::new("/busy/elsewhere"), Path::new("/busy").join(p).as_path()]);
                    send.send(p).unwrap();
                });
            }
            assert!(got.recv_timeout(Duration::from_millis(150)).is_err(), "all of these wait");
            drop(of("elsewhere"));
            drop(hanging);
            for _ in 0..4 {
                got.recv_timeout(Duration::from_secs(5)).unwrap();
            }
        });
    }

    #[test]
    fn many_with_several_paths_never_wait_for_each_other() {
        let names = ["/many/a", "/many/b", "/many/c", "/many/d/e", "/many/d"].map(Path::new);
        let inside = Mutex::new(0);
        std::thread::scope(|s| {
            for i in 0..8 {
                let (inside, names) = (&inside, &names);
                s.spawn(move || {
                    for n in 0..200 {
                        let _busy = hold([names[(i + n) % 5], names[(i * 3 + n) % 5], names[(i + 2 * n + 1) % 5]]);
                        *inside.lock().unwrap() += 1;
                    }
                });
            }
        });
        assert_eq!(*inside.lock().unwrap(), 1600);
    }
}
