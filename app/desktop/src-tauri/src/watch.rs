//! Changes from outside, from the system's own notifications (inotify, FSEvents, ReadDirectoryChangesW).
//!
//! A notification is only a hint where to look. What is reported to the interface comes from comparing the disk with a
//! snapshot of what the interface knows. So it does not matter how a program saves: vim renames the old file away and
//! creates a new one, others write a temporary file and rename it over; both end as one "change" of the file. Own
//! writes enter the snapshot when they are made and therefore are no change at all.
use crate::workspace::{Found, MAX_ENTRIES, Workspace};
use crate::write::{self, Hash, hex};
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// Silence that ends a burst of notifications, and the longest burst.
const QUIET: Duration = Duration::from_millis(40);
const LONGEST: Duration = Duration::from_millis(400);
/// A file that is gone or empty right now is often about to be written: look again after this time before saying so.
const GRACE: Duration = Duration::from_millis(120);
/// How often everything is compared if the system cannot watch (limit reached, network drive that refuses it).
const POLL: Duration = Duration::from_secs(3);

/// Larger files are compared by size and time only.
const MAX_HASHED: u64 = 20 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
struct Node {
    dir: bool,
    size: u64,
    modified: Option<std::time::SystemTime>,
    inode: u64,
    /// Content as the interface knows it, if it was read or written.
    hash: Option<Hash>,
}

impl Node {
    fn of(dir: bool, meta: &fs::Metadata) -> Self {
        #[cfg(unix)]
        let inode = std::os::unix::fs::MetadataExt::ino(meta);
        #[cfg(not(unix))]
        let inode = 0;
        Node { dir, size: if dir { 0 } else { meta.len() }, modified: if dir { None } else { meta.modified().ok() }, inode, hash: None }
    }

    fn same_place(&self, other: &Node) -> bool {
        self.dir == other.dir && self.size == other.size && self.modified == other.modified && self.inode == other.inode
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum What {
    UnlinkDir,
    Unlink,
    AddDir,
    Add,
    Change,
}

/// As `FileEvent` in core/backend.ts (`own` is always false here).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Event {
    pub event: What,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Batch {
    pub events: Vec<Event>,
    /// Notifications were lost: the interface reads everything again.
    pub reset: bool,
    /// The folder itself is gone (true) or back (false).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gone: Option<bool>,
}

/// What the interface knows of the disk.
#[derive(Debug, Default)]
pub struct Snapshot {
    nodes: BTreeMap<String, Node>,
    /// Only for a single file: the file and what is shown in it. They are watched even while they do not exist.
    wanted: BTreeSet<String>,
    pub truncated: bool,
}

/// One open file or folder with its snapshot. Shared by the commands of its window and the watcher.
pub struct Watched {
    pub ws: Workspace,
    snapshot: Mutex<Snapshot>,
    /// Beside the snapshot, because that is held while a file is written, and opening the folder must not wait for it.
    texts: Mutex<BTreeSet<String>>,
    /// The person gave up what is not saved: a write that is still under way stops before it changes the file.
    dropped: AtomicBool,
}

impl Watched {
    pub fn new(ws: Workspace) -> Arc<Self> {
        let wanted = ws.only.iter().cloned().collect();
        Arc::new(Watched { ws, snapshot: Mutex::new(Snapshot { wanted, ..Default::default() }), texts: Mutex::default(), dropped: AtomicBool::new(false) })
    }

    /// Does the interface have the text of `path`? Then it stays readable when it grows (commands.rs, MAX_OPEN).
    pub fn has_text(&self, path: &str) -> bool {
        self.texts.lock().unwrap_or_else(|e| e.into_inner()).contains(path)
    }

    pub fn keep_text(&self, path: &str) {
        self.texts.lock().unwrap_or_else(|e| e.into_inner()).insert(path.into());
    }

    pub fn drop_changes(&self) {
        self.dropped.store(true, Ordering::SeqCst);
    }

    pub fn is_dropped(&self) -> bool {
        self.dropped.load(Ordering::SeqCst)
    }

    /// The folders shown here, for cleaning up what an earlier start left behind.
    pub fn folders(&self) -> Vec<PathBuf> {
        let snap = self.lock();
        let inside = if self.ws.only.is_some() { Vec::new() } else { snap.nodes.iter().filter(|(_, n)| n.dir).map(|(p, _)| self.ws.disk(p)).collect() };
        std::iter::once(self.ws.root.clone()).chain(inside).collect()
    }

    /// Held while the app itself changes something, so that the watcher compares only afterwards.
    pub fn lock(&self) -> MutexGuard<'_, Snapshot> {
        self.snapshot.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Reads the list anew; the snapshot is then exactly what the interface gets.
    pub fn list(&self) -> Vec<Found> {
        let mut snap = self.lock();
        let fresh = self.scan(&snap);
        let old = std::mem::replace(&mut snap.nodes, fresh.0);
        snap.truncated = fresh.1;
        // A text that changed meanwhile keeps its known content: the watcher then still reports the change
        for (path, node) in &mut snap.nodes {
            if let Some(o) = old.get(path) {
                if o.hash.is_some() && !o.same_place(node) { *node = o.clone() } else { node.hash = o.hash }
            }
        }
        snap.nodes.iter().map(|(path, n)| Found { path: path.clone(), dir: n.dir, size: n.size }).collect()
    }

    fn scan(&self, snap: &Snapshot) -> (BTreeMap<String, Node>, bool) {
        if self.ws.only.is_some() {
            let look = |path: &String| self.ws.look(path).filter(|(dir, _)| !dir).map(|(_, m)| (path.clone(), Node::of(false, &m)));
            return (snap.wanted.iter().filter_map(look).collect(), false);
        }
        let (found, truncated) = self.ws.walk("", MAX_ENTRIES);
        (found.into_iter().map(|(f, m)| (f.path, Node::of(f.dir, &m))).collect(), truncated)
    }

    /// Files next to the single file that it shows. Returns those that were not watched before.
    pub fn want(&self, paths: impl IntoIterator<Item = String>) -> Vec<String> {
        let mut snap = self.lock();
        paths.into_iter().filter(|p| snap.wanted.insert(p.clone())).collect()
    }

    /// Compares `touched` (all of it with None) with the disk, updates the snapshot and returns the differences.
    fn compare(&self, touched: Option<&BTreeSet<String>>) -> Vec<Event> {
        let mut snap = self.lock();
        let mut events = Vec::new();
        let Some(touched) = touched else {
            let (fresh, truncated) = self.scan(&snap);
            snap.truncated = truncated;
            let old: BTreeSet<String> = snap.nodes.keys().cloned().collect();
            for path in old.iter().filter(|p| !fresh.contains_key(*p)) {
                remove(&mut snap, path, &mut events);
            }
            for (path, node) in fresh {
                self.settle(&mut snap, &path, node, false, &mut events);
            }
            return sorted(events);
        };
        for path in touched {
            if self.ws.only.is_some() && !snap.wanted.contains(path) {
                continue;
            }
            let now = self.ws.look(path).map(|(dir, m)| Node::of(dir, &m));
            let known = snap.nodes.get(path).cloned();
            let same_kind = matches!((&known, &now), (Some(k), Some(n)) if k.dir == n.dir && (!k.dir || k.inode == n.inode));
            if known.is_some() && !same_kind {
                let inside = format!("{path}/");
                let below: Vec<String> = snap.nodes.range(inside.clone()..).take_while(|(p, _)| p.starts_with(&inside)).map(|(p, _)| p.clone()).collect();
                for p in below.iter().rev().chain([path]) {
                    remove(&mut snap, p, &mut events);
                }
            }
            let Some(node) = now else { continue };
            // Something in a folder that is cut off or still unknown: its folder reports it
            let parent_known = path.rsplit_once('/').is_none_or(|(parent, _)| snap.nodes.contains_key(parent) || self.ws.only.is_some());
            let cache = path.rsplit_once('/').is_some_and(|(parent, _)| self.ws.disk(parent).join("CACHEDIR.TAG").exists());
            if !parent_known || cache || (snap.truncated && !snap.nodes.contains_key(path) && snap.nodes.len() >= MAX_ENTRIES) {
                continue;
            }
            let new_dir = node.dir && !snap.nodes.contains_key(path);
            self.settle(&mut snap, path, node, true, &mut events);
            if new_dir {
                let room = MAX_ENTRIES.saturating_sub(snap.nodes.len());
                let (found, truncated) = self.ws.walk(path, room);
                snap.truncated |= truncated;
                for (f, m) in found {
                    self.settle(&mut snap, &f.path, Node::of(f.dir, &m), true, &mut events);
                }
            }
        }
        sorted(events)
    }

    /// Takes the state `node` of `path` into the snapshot and reports the difference. `look_inside`: the path was named by a
    /// notification, so its content counts even if size and time are the same.
    fn settle(&self, snap: &mut Snapshot, path: &str, mut node: Node, look_inside: bool, events: &mut Vec<Event>) {
        let known = snap.nodes.get(path);
        let version = |hash: &Option<Hash>| hash.as_ref().map(hex);
        match known {
            None => {
                let what = if node.dir { What::AddDir } else { What::Add };
                node.hash = if node.dir { None } else { self.hash_now(path, &node) };
                events.push(Event { event: what, path: path.into(), version: version(&node.hash) });
            }
            Some(k) if node.dir || (k.same_place(&node) && (!look_inside || k.hash.is_none())) => node.hash = k.hash,
            Some(k) => {
                node.hash = self.hash_now(path, &node);
                if k.hash.is_none() || node.hash != k.hash {
                    events.push(Event { event: What::Change, path: path.into(), version: version(&node.hash) });
                }
            }
        }
        snap.nodes.insert(path.into(), node);
    }

    /// Version of a text; images and attachments have none.
    fn hash_now(&self, path: &str, node: &Node) -> Option<Hash> {
        if !is_text(path) || node.size > MAX_HASHED {
            return None;
        }
        fs::read(self.ws.disk(path)).ok().map(|b| write::hash(&b))
    }
}

/// The extensions the editor loads as text (TEXT_EXT in core/store.ts, YAML) and Markdown under its other names.
pub fn is_text(path: &str) -> bool {
    let ext = path.rsplit('/').next().and_then(|n| n.rsplit_once('.')).map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    matches!(ext.as_str(), "md" | "markdown" | "mdown" | "mkd" | "viz" | "css" | "json" | "txt" | "html" | "js" | "yaml" | "yml")
}

fn remove(snap: &mut Snapshot, path: &str, events: &mut Vec<Event>) {
    if let Some(n) = snap.nodes.remove(path) {
        events.push(Event { event: if n.dir { What::UnlinkDir } else { What::Unlink }, path: path.into(), version: None });
    }
}

/// Removed before added, so that a rename reads as one.
fn sorted(mut events: Vec<Event>) -> Vec<Event> {
    events.sort_by_key(|e| match e.event {
        What::Unlink => 0,
        What::UnlinkDir => 1,
        What::AddDir => 2,
        What::Add => 3,
        What::Change => 4,
    });
    events
}

impl Snapshot {
    /// After reading or writing: the interface knows this content. `path` itself, without the folders around it.
    pub fn knows(&mut self, ws: &Workspace, path: &str, hash: Option<Hash>) {
        match ws.look(path) {
            Some((dir, meta)) => {
                let mut node = Node::of(dir, &meta);
                node.hash = hash;
                self.nodes.insert(path.into(), node);
            }
            None => {
                self.nodes.remove(path);
            }
        }
    }

    /// The content known for `path` was read; size and time stay as they were seen before reading.
    pub fn read(&mut self, path: &str, hash: Hash) {
        if let Some(n) = self.nodes.get_mut(path) {
            n.hash = Some(hash);
        }
    }

    /// After a change of the app itself to `path` and everything below it: takes the disk as it is, without reporting it.
    pub fn accept(&mut self, watched: &Watched, path: &str) {
        let ws = &watched.ws;
        // The folders on the way may be new too
        for (i, _) in path.match_indices('/') {
            if !self.nodes.contains_key(&path[..i]) {
                self.knows(ws, &path[..i], None);
            }
        }
        let inside = format!("{path}/");
        let below: Vec<String> = self.nodes.range(inside.clone()..).take_while(|(p, _)| p.starts_with(&inside)).map(|(p, _)| p.clone()).collect();
        for p in below {
            self.nodes.remove(&p);
        }
        self.knows(ws, path, None);
        if self.nodes.get(path).is_some_and(|n| n.dir) {
            for (f, meta) in ws.walk(path, MAX_ENTRIES.saturating_sub(self.nodes.len())).0 {
                self.nodes.insert(f.path, Node::of(f.dir, &meta));
            }
        }
    }

    /// A rename of the app itself: the known contents move along.
    pub fn renamed(&mut self, watched: &Watched, from: &str, to: &str) {
        let inside = format!("{from}/");
        let known: Vec<(String, Hash)> = self
            .nodes
            .iter()
            .filter(|(p, _)| *p == from || p.starts_with(&inside))
            .filter_map(|(p, n)| n.hash.map(|h| (format!("{to}{}", &p[from.len()..]), h)))
            .collect();
        {
            let mut texts = watched.texts.lock().unwrap_or_else(|e| e.into_inner());
            let moved: Vec<String> = texts.iter().filter(|p| *p == from || p.starts_with(&inside)).cloned().collect();
            for p in moved {
                texts.remove(&p);
                texts.insert(format!("{to}{}", &p[from.len()..]));
            }
        }
        self.accept(watched, from);
        self.accept(watched, to);
        for (path, hash) in known {
            self.read(&path, hash);
        }
    }
}

enum Message {
    Fs(notify::Result<notify::Event>),
    /// Compare everything, e.g. because the window is in front again: catches what a network drive does not report.
    Look,
    /// Files that are shown now for the first time: watch their folders.
    Wanted(Vec<String>),
    Stop,
}

/// Follows an open file or folder until it is dropped.
pub struct Watch {
    send: Sender<Message>,
}

impl Drop for Watch {
    fn drop(&mut self) {
        let _ = self.send.send(Message::Stop);
    }
}

impl Watch {
    pub fn start(watched: Arc<Watched>, report: impl Fn(Batch) + Send + 'static) -> Self {
        let (send, receive) = mpsc::channel();
        let from_system = send.clone();
        std::thread::Builder::new()
            .name("watch".into())
            .spawn(move || {
                let watcher = notify::recommended_watcher(move |e| {
                    let _ = from_system.send(Message::Fs(e));
                });
                Follow { watched, watcher: watcher.ok(), folders: BTreeMap::new(), poll: false, gone: false, report: Box::new(report) }.run(receive);
            })
            .expect("a thread can be started");
        Watch { send }
    }

    pub fn look(&self) {
        let _ = self.send.send(Message::Look);
    }

    pub fn wanted(&self, paths: Vec<String>) {
        let _ = self.send.send(Message::Wanted(paths));
    }
}

struct Follow {
    watched: Arc<Watched>,
    watcher: Option<RecommendedWatcher>,
    /// Watched folders with their inode: one that was replaced has to be watched anew under the same name.
    folders: BTreeMap<PathBuf, u64>,
    /// Watching failed somewhere: compare everything every few seconds as well.
    poll: bool,
    gone: bool,
    report: Box<dyn Fn(Batch) + Send>,
}

impl Follow {
    fn run(mut self, receive: Receiver<Message>) {
        // Also finds what changed between reading the list and watching
        self.compare(None, false);
        loop {
            let first = if self.poll || self.gone {
                match receive.recv_timeout(POLL) {
                    Ok(m) => m,
                    Err(RecvTimeoutError::Timeout) => Message::Look,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            } else {
                match receive.recv() {
                    Ok(m) => m,
                    Err(_) => return,
                }
            };
            let mut heard = Heard::default();
            if !heard.take(&self.watched.ws, first) || !collect(&receive, &mut heard, &self.watched.ws, QUIET, LONGEST) {
                return;
            }
            if self.in_between(&heard.touched) && !collect(&receive, &mut heard, &self.watched.ws, GRACE, GRACE) {
                return;
            }
            if self.check_root() {
                continue;
            }
            if heard.lost {
                self.compare(None, true);
            } else if heard.all {
                self.compare(None, false);
            } else if !heard.touched.is_empty() {
                self.compare(Some(&heard.touched), false);
            }
        }
    }

    /// The watches belong to folders that are gone, even if there are new ones with the same names.
    fn forget_folders(&mut self) {
        for (dir, _) in std::mem::take(&mut self.folders) {
            if let Some(w) = &mut self.watcher {
                let _ = w.unwatch(&dir);
            }
        }
    }

    /// Is a known file missing or empty right now? Then its program is probably in the middle of saving.
    fn in_between(&self, touched: &BTreeSet<String>) -> bool {
        let snap = self.watched.lock();
        touched.iter().any(|p| snap.nodes.get(p).is_some_and(|n| !n.dir && n.size > 0) && self.watched.ws.look(p).is_none_or(|(dir, m)| !dir && m.len() == 0))
    }

    /// The folder itself was moved, deleted or its drive removed, or it is back. True while it is gone.
    fn check_root(&mut self) -> bool {
        let gone = !self.watched.ws.root.is_dir();
        if gone != self.gone {
            self.gone = gone;
            if !gone {
                self.forget_folders();
            }
            (self.report)(Batch { gone: Some(gone), ..Default::default() });
            if !gone {
                self.compare(None, true);
            }
        }
        gone
    }

    fn compare(&mut self, touched: Option<&BTreeSet<String>>, reset: bool) {
        let mut events = self.watched.compare(touched);
        // Something may have been put into a new folder before it was watched: look again until there is no new one
        for _ in 0..8 {
            if !self.watch_folders() {
                break;
            }
            events.extend(self.watched.compare(None));
        }
        if reset || !events.is_empty() {
            (self.report)(Batch { events, reset, gone: None });
        }
    }

    /// Watches exactly the folders of the snapshot, also those the app itself has created or moved. True if one is new.
    fn watch_folders(&mut self) -> bool {
        let ws = &self.watched.ws;
        let wanted: BTreeMap<PathBuf, u64> = if ws.only.is_some() {
            let snap = self.watched.lock();
            snap.wanted.iter().filter_map(|p| ws.disk(p).parent().filter(|d| d.is_dir()).map(|d| (d.to_path_buf(), 0))).collect()
        } else if cfg!(target_os = "linux") {
            // A watch per folder: a recursive one would also cover .git and node_modules, with thousands of folders
            let snap = self.watched.lock();
            snap.nodes.iter().filter(|(_, n)| n.dir).map(|(p, n)| (ws.disk(p), n.inode)).chain([(ws.root.clone(), 0)]).collect()
        } else {
            BTreeMap::from([(ws.root.clone(), 0)])
        };
        let mode = if cfg!(target_os = "linux") || ws.only.is_some() { RecursiveMode::NonRecursive } else { RecursiveMode::Recursive };
        let old: Vec<PathBuf> = self.folders.iter().filter(|(p, inode)| wanted.get(*p) != Some(inode)).map(|(p, _)| p.clone()).collect();
        for dir in old {
            self.folders.remove(&dir);
            if let Some(w) = &mut self.watcher {
                let _ = w.unwatch(&dir);
            }
        }
        let mut new = false;
        self.poll = false;
        for (dir, inode) in wanted {
            if self.folders.contains_key(&dir) {
                continue;
            }
            match self.watcher.as_mut().map(|w| w.watch(&dir, mode)) {
                Some(Ok(())) => {
                    self.folders.insert(dir, inode);
                    new = true;
                }
                // Gone again already is no reason to poll
                _ => self.poll |= dir.is_dir(),
            }
        }
        new
    }
}

#[derive(Default)]
struct Heard {
    touched: BTreeSet<String>,
    all: bool,
    lost: bool,
}

impl Heard {
    /// False: stop.
    fn take(&mut self, ws: &Workspace, m: Message) -> bool {
        match m {
            Message::Stop => return false,
            Message::Look => self.all = true,
            Message::Wanted(paths) => self.touched.extend(paths),
            Message::Fs(Err(_)) => self.lost = true,
            Message::Fs(Ok(e)) if e.need_rescan() => self.lost = true,
            Message::Fs(Ok(e)) if matches!(e.kind, EventKind::Access(_)) => {}
            Message::Fs(Ok(e)) => {
                for path in &e.paths {
                    match ws.relative(path) {
                        // The folder itself: moved or deleted, or a system that only says "something in here"
                        Some(rel) if rel.is_empty() => self.all = true,
                        Some(rel) => {
                            self.touched.insert(rel);
                        }
                        None => {}
                    }
                }
            }
        }
        true
    }
}

/// Takes everything that comes until it is quiet for `quiet`, but not longer than `longest`. False: stop.
fn collect(receive: &Receiver<Message>, heard: &mut Heard, ws: &Workspace, quiet: Duration, longest: Duration) -> bool {
    let end = Instant::now() + longest;
    loop {
        let left = end.saturating_duration_since(Instant::now()).min(quiet);
        if left.is_zero() {
            return true;
        }
        match receive.recv_timeout(left) {
            Ok(m) => {
                if !heard.take(ws, m) {
                    return false;
                }
            }
            Err(RecvTimeoutError::Timeout) => return true,
            Err(RecvTimeoutError::Disconnected) => return false,
        }
    }
}
