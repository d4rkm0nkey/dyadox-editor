//! Changes from outside, with the real notifications of the system.
use dyadox_desktop::apply::{Change, apply};
use dyadox_desktop::watch::{Batch, Watch, Watched, What};
use dyadox_desktop::workspace::Workspace;
use dyadox_desktop::write::{Base, hash, hex, write};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};
use tempfile::TempDir;

struct Fixture {
    _dir: TempDir,
    root: PathBuf,
    watched: Arc<Watched>,
    watch: Watch,
    batches: Receiver<Batch>,
}

fn follow(files: &[(&str, &str)], only: Option<&str>) -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let root = dunce::canonicalize(dir.path()).unwrap();
    for (path, text) in files {
        let p = root.join(path);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }
    let ws = only.map_or_else(|| Workspace::folder(&root), |o| Workspace::file(&root.join(o))).unwrap();
    let watched = Watched::new(ws);
    // As the interface does: list, read, then listen
    for f in watched.list() {
        if !f.dir {
            watched.lock().read(&f.path, hash(&fs::read(root.join(&f.path)).unwrap()));
        }
    }
    let (send, batches) = channel();
    let watch = Watch::start(watched.clone(), move |b| {
        let _ = send.send(b);
    });
    std::thread::sleep(Duration::from_millis(150));
    Fixture { _dir: dir, root, watched, watch, batches }
}

impl Fixture {
    /// Everything reported until it is quiet for a while.
    fn events(&self) -> Vec<(What, String)> {
        let mut out = Vec::new();
        let mut wait = Duration::from_secs(4);
        while let Ok(b) = self.batches.recv_timeout(wait) {
            out.extend(b.events.into_iter().map(|e| (e.event, e.path)));
            wait = Duration::from_millis(450);
        }
        out
    }

    fn silent(&self) {
        assert_eq!(self.batches.recv_timeout(Duration::from_millis(700)).ok(), None);
    }
}

fn is(events: Vec<(What, String)>, expected: &[(What, &str)]) {
    let events: Vec<(What, &str)> = events.iter().map(|(w, p)| (*w, p.as_str())).collect();
    assert_eq!(events, expected);
}

#[test]
fn reports_a_change_with_its_version_quickly() {
    let f = follow(&[("a.md", "old")], None);
    let start = Instant::now();
    fs::write(f.root.join("a.md"), "new").unwrap();
    let b = f.batches.recv_timeout(Duration::from_secs(4)).unwrap();
    let took = start.elapsed();
    assert_eq!((b.events[0].event, b.events[0].path.as_str(), b.events[0].version.as_deref()), (What::Change, "a.md", Some(hex(&hash(b"new")).as_str())));
    assert!(took < Duration::from_millis(1000), "{took:?}");
    println!("a change took {took:?}");
    f.silent();
}

#[test]
fn editors_that_save_by_renaming_make_one_change() {
    let f = follow(&[("a.md", "old")], None);
    let p = f.root.join("a.md");
    // vim with backupcopy=no: probe file, old file aside, new file, backup gone
    fs::write(f.root.join("4913"), "").unwrap();
    fs::remove_file(f.root.join("4913")).unwrap();
    fs::rename(&p, f.root.join("a.md~")).unwrap();
    fs::write(&p, "by vim").unwrap();
    fs::remove_file(f.root.join("a.md~")).unwrap();
    is(f.events(), &[(What::Change, "a.md")]);
    // Temporary file renamed over the old one (gedit, VS Code with atomic saving, this app)
    fs::write(f.root.join(".a.md.tmp"), "by rename").unwrap();
    fs::rename(f.root.join(".a.md.tmp"), &p).unwrap();
    is(f.events(), &[(What::Change, "a.md")]);
    // Deleted and written again a moment later
    fs::remove_file(&p).unwrap();
    std::thread::sleep(Duration::from_millis(80));
    fs::write(&p, "again").unwrap();
    is(f.events(), &[(What::Change, "a.md")]);
    // Emptied and filled a moment later: the empty state is not reported
    fs::write(&p, "").unwrap();
    std::thread::sleep(Duration::from_millis(80));
    fs::write(&p, "filled").unwrap();
    is(f.events(), &[(What::Change, "a.md")]);
}

/// Linux and macOS allow such names; macOS on APFS refuses them.
#[cfg(target_os = "linux")]
#[test]
fn a_name_that_is_not_utf8_does_not_disturb() {
    use std::os::unix::ffi::OsStringExt;
    let f = follow(&[("a.md", "old")], None);
    let bad = f.root.join(std::ffi::OsString::from_vec(b"caf\xe9.md".to_vec()));
    fs::write(&bad, "x").unwrap();
    fs::create_dir(f.root.join(std::ffi::OsString::from_vec(b"\xff".to_vec()))).unwrap();
    f.silent();
    fs::remove_file(&bad).unwrap();
    fs::write(f.root.join("a.md"), "new").unwrap();
    is(f.events(), &[(What::Change, "a.md")]);
}

#[test]
fn real_vim_makes_one_change() {
    let Ok(vim) = std::process::Command::new("vim").arg("--version").output() else {
        return println!("skipped: no vim");
    };
    assert!(vim.status.success());
    let f = follow(&[("a.md", "old\n")], None);
    for option in ["backupcopy=no", "backupcopy=yes"] {
        let done = std::process::Command::new("vim")
            .args(["-u", "NONE", "-es", "-c", &format!("set nocompatible writebackup {option}"), "-c", &format!("normal A {option}"), "-c", "wq"])
            .arg(f.root.join("a.md"))
            .status()
            .unwrap();
        assert!(done.success());
        assert!(fs::read_to_string(f.root.join("a.md")).unwrap().contains(option));
        is(f.events(), &[(What::Change, "a.md")]);
    }
}

#[test]
fn new_deleted_and_renamed_files_and_folders() {
    let f = follow(&[("a.md", "a"), ("sub/b.md", "b"), ("sub/deep/c.md", "c")], None);
    fs::write(f.root.join("n.md"), "n").unwrap();
    is(f.events(), &[(What::Add, "n.md")]);
    fs::rename(f.root.join("n.md"), f.root.join("m.md")).unwrap();
    is(f.events(), &[(What::Unlink, "n.md"), (What::Add, "m.md")]);
    fs::remove_file(f.root.join("m.md")).unwrap();
    is(f.events(), &[(What::Unlink, "m.md")]);
    fs::rename(f.root.join("sub"), f.root.join("other")).unwrap();
    let e = f.events();
    let has = |w, p: &str| e.contains(&(w, p.to_string()));
    assert!(has(What::UnlinkDir, "sub") && has(What::UnlinkDir, "sub/deep") && has(What::Unlink, "sub/deep/c.md") && has(What::Unlink, "sub/b.md"), "{e:?}");
    assert!(has(What::AddDir, "other") && has(What::AddDir, "other/deep") && has(What::Add, "other/deep/c.md") && has(What::Add, "other/b.md"), "{e:?}");
    // The moved folder is watched under its new name, a new one at once with what is put into it
    fs::write(f.root.join("other/deep/c.md"), "changed").unwrap();
    is(f.events(), &[(What::Change, "other/deep/c.md")]);
    fs::create_dir_all(f.root.join("x/y/z")).unwrap();
    fs::write(f.root.join("x/y/z/p.md"), "p").unwrap();
    assert!(f.events().contains(&(What::Add, "x/y/z/p.md".into())));
    fs::write(f.root.join("x/y/z/p.md"), "pp").unwrap();
    is(f.events(), &[(What::Change, "x/y/z/p.md")]);
}

#[test]
fn own_changes_and_unimportant_ones_are_silent() {
    let f = follow(&[("a.md", "old"), ("b.md", "b"), (".git/HEAD", "x"), ("node_modules/m.js", "x")], None);
    let w = &f.watched;
    {
        let mut snap = w.lock();
        write(&f.root.join("a.md"), b"mine", Base::Version(hash(b"old")), "a.md").unwrap();
        snap.knows(&w.ws, "a.md", Some(hash(b"mine")));
    }
    f.silent();
    {
        let mut snap = w.lock();
        apply(&w.ws, &[Change::Rename { from: "b.md".into(), to: "new/c.md".into() }], &|_| Ok(())).unwrap();
        snap.renamed(w, "b.md", "new/c.md");
    }
    f.silent();
    fs::write(f.root.join(".git/HEAD"), "y").unwrap();
    fs::write(f.root.join("node_modules/m.js"), "y").unwrap();
    // Written again with the same text (git checkout back and forth, a formatter without findings)
    fs::write(f.root.join("a.md"), "mine").unwrap();
    f.silent();
    // The folder made by the own rename is watched like any other
    fs::write(f.root.join("new/c.md"), "theirs").unwrap();
    is(f.events(), &[(What::Change, "new/c.md")]);
}

#[test]
fn a_single_file_and_what_it_shows() {
    let f = follow(&[("a.md", "a"), ("b.md", "b"), ("img/x.png", "x")], Some("a.md"));
    let new = f.watched.want(["img/x.png".to_string(), "img/later.png".into()]);
    f.watch.wanted(new);
    is(f.events(), &[(What::Add, "img/x.png")]);
    fs::write(f.root.join("b.md"), "other").unwrap();
    fs::write(f.root.join("img/unknown.png"), "u").unwrap();
    f.silent();
    fs::write(f.root.join("img/x.png"), "xx").unwrap();
    fs::write(f.root.join("img/later.png"), "l").unwrap();
    is(f.events(), &[(What::Add, "img/later.png"), (What::Change, "img/x.png")]);
    fs::write(f.root.join("a.md"), "aa").unwrap();
    is(f.events(), &[(What::Change, "a.md")]);
    fs::rename(f.root.join("a.md"), f.root.join("z.md")).unwrap();
    is(f.events(), &[(What::Unlink, "a.md")]);
}

#[test]
fn many_changes_at_once_are_all_found() {
    let f = follow(&[("a.md", "a")], None);
    for d in 0..40 {
        fs::create_dir(f.root.join(format!("d{d}"))).unwrap();
        for n in 0..25 {
            fs::write(f.root.join(format!("d{d}/{n}.md")), "x").unwrap();
        }
    }
    let e = f.events();
    let added: std::collections::BTreeSet<_> = e.iter().filter(|(w, _)| *w == What::Add).map(|(_, p)| p).collect();
    assert_eq!(added.len(), 1000);
    assert_eq!(e.len(), 1040, "each only once");
}

#[test]
fn says_when_the_folder_is_gone_and_back() {
    let f = follow(&[("docs/a.md", "a")], None);
    let ws = Workspace::folder(&f.root.join("docs")).unwrap();
    let watched = Watched::new(ws);
    watched.list();
    let (send, batches) = channel();
    let _watch = Watch::start(watched, move |b| {
        let _ = send.send(b);
    });
    std::thread::sleep(Duration::from_millis(150));
    fs::rename(f.root.join("docs"), f.root.join("away")).unwrap();
    let gone = |want| (0..20).any(|_| batches.recv_timeout(Duration::from_secs(5)).is_ok_and(|b| b.gone == Some(want)));
    assert!(gone(true));
    fs::rename(f.root.join("away"), f.root.join("docs")).unwrap();
    assert!(gone(false));
    fs::write(f.root.join("docs/a.md"), "changed").unwrap();
    assert!((0..5).any(|_| { batches.recv_timeout(Duration::from_secs(4)).is_ok_and(|b| b.events.iter().any(|e| e.path == "a.md")) }));
}
