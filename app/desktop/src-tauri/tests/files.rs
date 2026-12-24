//! Reading, writing and moving files: nothing is lost, nothing outside is touched.
use dyadox_desktop::apply::{Change, apply};
use dyadox_desktop::error::Code;
use dyadox_desktop::workspace::Workspace;
use dyadox_desktop::write::{Base, Written, hash, hex, sweep, write, write_raw, write_unless};
use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

fn folder(files: &[(&str, &str)]) -> (TempDir, Workspace) {
    let dir = tempfile::tempdir().unwrap();
    let docs = dir.path().join("docs");
    fs::create_dir(&docs).unwrap();
    for (path, text) in files {
        let p = docs.join(path);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, text).unwrap();
    }
    let ws = Workspace::folder(&docs).unwrap();
    (dir, ws)
}

fn all_files(root: &Path) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut todo = vec![root.to_path_buf()];
    while let Some(d) = todo.pop() {
        for e in fs::read_dir(d).unwrap().flatten() {
            let p = e.path();
            if p.is_dir() {
                todo.push(p);
            } else {
                out.push((p.strip_prefix(root).unwrap().to_string_lossy().into_owned(), fs::read_to_string(&p).unwrap()));
            }
        }
    }
    out.sort();
    out
}

fn base(text: &str) -> Base {
    Base::Version(hash(text.as_bytes()))
}

fn put(path: &str, text: &str, version: Option<&str>) -> Change {
    Change::Write { path: path.into(), text: text.into(), version: version.map(|v| hex(&hash(v.as_bytes()))) }
}
fn mv(from: &str, to: &str) -> Change {
    Change::Rename { from: from.into(), to: to.into() }
}
fn rm(path: &str) -> Change {
    Change::Remove { path: path.into() }
}

/// Stands in for the trash: moves into a folder next to the docs.
fn trash_into(bin: PathBuf) -> impl Fn(&[PathBuf]) -> Result<(), String> {
    move |paths| {
        fs::create_dir_all(&bin).unwrap();
        paths.iter().try_for_each(|p| fs::rename(p, bin.join(p.file_name().unwrap()))).map_err(|e| e.to_string())
    }
}

// --- Writing ---------------------------------------------------------------------------------------------------------

#[test]
fn version_is_the_sha256_of_the_bytes() {
    assert_eq!(hex(&hash(b"abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
}

#[test]
fn writes_whole_and_leaves_nothing_behind() {
    let (_dir, ws) = folder(&[("a.md", "old")]);
    let p = ws.root.join("a.md");
    assert_eq!(write(&p, b"new", base("old"), "a.md").unwrap(), Written::Done(hash(b"new")));
    assert_eq!(all_files(&ws.root), [("a.md".into(), "new".into())]);
    // A reader that had the old file open still has all of the old text: it was replaced, not overwritten
    use std::io::Read;
    let mut open = fs::File::open(&p).unwrap();
    write(&p, b"newer", base("new"), "a.md").unwrap();
    let mut text = String::new();
    open.read_to_string(&mut text).unwrap();
    assert_eq!(text, "new");
}

#[test]
fn refuses_to_overwrite_what_it_does_not_know() {
    let (_dir, ws) = folder(&[("a.md", "theirs")]);
    let p = ws.root.join("a.md");
    assert_eq!(write(&p, b"mine", base("old"), "a.md").unwrap(), Written::Conflict(Some(hash(b"theirs"))));
    assert_eq!(write(&p, b"mine", Base::New, "a.md").unwrap(), Written::Conflict(Some(hash(b"theirs"))));
    assert_eq!(write(&ws.root.join("gone.md"), b"mine", base("old"), "gone.md").unwrap(), Written::Conflict(None));
    assert_eq!(all_files(&ws.root), [("a.md".into(), "theirs".into())]);
}

#[test]
fn only_one_of_many_writers_wins() {
    let (_dir, ws) = folder(&[("a.md", "old")]);
    let p = ws.root.join("a.md");
    let done = std::thread::scope(|s| {
        let all: Vec<_> = (0..16)
            .map(|i| {
                let p = &p;
                s.spawn(move || write(p, format!("text {i}").as_bytes(), base("old"), "a.md").unwrap())
            })
            .collect();
        all.into_iter().map(|t| t.join().unwrap()).filter(|w| matches!(w, Written::Done(_))).count()
    });
    assert_eq!(done, 1);
}

#[test]
fn creates_missing_folders_for_a_new_file() {
    let (_dir, ws) = folder(&[]);
    let p = ws.for_writing("Page/layout.json").unwrap();
    write(&p, b"{}", Base::New, "Page/layout.json").unwrap();
    assert_eq!(all_files(&ws.root), [("Page/layout.json".into(), "{}".into())]);
}

#[cfg(unix)]
mod unix {
    use super::*;
    use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};

    #[test]
    fn keeps_permissions_and_attributes() {
        let (_dir, ws) = folder(&[("a.md", "old")]);
        let p = ws.root.join("a.md");
        fs::set_permissions(&p, fs::Permissions::from_mode(0o640)).unwrap();
        let tagged = rustix::fs::setxattr(&p, "user.xdg.tags", b"work", rustix::fs::XattrFlags::empty()).is_ok();
        write(&p, b"new", base("old"), "a.md").unwrap();
        assert_eq!(fs::metadata(&p).unwrap().mode() & 0o7777, 0o640);
        if tagged {
            let mut value = [0; 16];
            let n = rustix::fs::getxattr(&p, "user.xdg.tags", &mut value).unwrap();
            assert_eq!(&value[..n], b"work");
        }
        // A new file is as readable as any other new file, not private as temporary files are
        write(&ws.root.join("new.md"), b"x", Base::New, "new.md").unwrap();
        fs::write(ws.root.join("other.md"), "x").unwrap();
        assert_eq!(fs::metadata(ws.root.join("new.md")).unwrap().mode(), fs::metadata(ws.root.join("other.md")).unwrap().mode());
    }

    #[test]
    fn keeps_links() {
        let (dir, ws) = folder(&[("a.md", "old"), ("hard.md", "h")]);
        symlink("a.md", ws.root.join("link.md")).unwrap();
        write(&ws.for_writing("link.md").unwrap(), b"new", base("old"), "link.md").unwrap();
        assert!(fs::symlink_metadata(ws.root.join("link.md")).unwrap().is_symlink());
        assert_eq!(fs::read_to_string(ws.root.join("a.md")).unwrap(), "new");
        // Both names of a hard link go on showing the same text
        fs::hard_link(ws.root.join("hard.md"), dir.path().join("twin.md")).unwrap();
        write(&ws.root.join("hard.md"), b"much longer", base("h"), "hard.md").unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("twin.md")).unwrap(), "much longer");
        write(&ws.root.join("hard.md"), b"s", base("much longer"), "hard.md").unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("twin.md")).unwrap(), "s");
    }

    #[test]
    fn respects_write_protection() {
        let (_dir, ws) = folder(&[("a.md", "old"), ("sub/b.md", "old")]);
        let p = ws.root.join("a.md");
        fs::set_permissions(&p, fs::Permissions::from_mode(0o444)).unwrap();
        assert_eq!(write(&p, b"new", base("old"), "a.md").unwrap_err().code, Code::ReadOnly);
        // The folder takes no new files but the file may be changed: written in place
        let sub = ws.root.join("sub");
        fs::set_permissions(&sub, fs::Permissions::from_mode(0o555)).unwrap();
        assert!(matches!(write(&sub.join("b.md"), b"new", base("old"), "sub/b.md").unwrap(), Written::Done(_)));
        assert_eq!(fs::read_to_string(sub.join("b.md")).unwrap(), "new");
        fs::set_permissions(&sub, fs::Permissions::from_mode(0o755)).unwrap();
    }

    /// Needs a small file system of its own, which docker/run.sh provides.
    #[test]
    fn a_full_disk_leaves_the_file_alone() {
        use std::io::Write;
        use std::sync::atomic::{AtomicBool, Ordering};
        let Some(disk) = std::env::var_os("DYADOX_SMALL_DISK") else {
            return println!("skipped: no small disk");
        };
        let dir = tempfile::tempdir_in(disk).unwrap();
        let old = vec![b'o'; 100_000];
        let names = ["plain.md", "linked.md"];
        for n in names {
            fs::write(dir.path().join(n), &old).unwrap();
        }
        fs::hard_link(dir.path().join("linked.md"), dir.path().join("twin.md")).unwrap();
        let mut fill = fs::File::create(dir.path().join("fill")).unwrap();
        while fill.write(&[0; 4096]).is_ok() {}
        drop(fill);
        for (name, len) in [("plain.md", 100_000), ("plain.md", 300_000), ("linked.md", 300_000)] {
            let p = dir.path().join(name);
            let inode = fs::metadata(&p).unwrap().ino();
            let new = vec![b'n'; len];
            let stop = AtomicBool::new(false);
            // Somebody reads all the time: never anything but the old text
            let torn = std::thread::scope(|s| {
                let reader = s.spawn(|| {
                    let mut torn = 0;
                    while !stop.load(Ordering::Relaxed) {
                        torn += (fs::read(&p).unwrap() != old) as u32;
                    }
                    torn
                });
                for _ in 0..100 {
                    assert_eq!(write(&p, &new, Base::Version(hash(&old)), name).unwrap_err().code, Code::Full, "{name} {len}");
                }
                stop.store(true, Ordering::Relaxed);
                reader.join().unwrap()
            });
            assert_eq!((torn, fs::read(&p).unwrap() == old, fs::metadata(&p).unwrap().ino()), (0, true, inode), "{name} {len}");
        }
        assert_eq!(write(&dir.path().join("new.md"), &old, Base::New, "new.md").unwrap_err().code, Code::Full);
        let mut left: Vec<_> = fs::read_dir(dir.path()).unwrap().flatten().map(|e| e.file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, ["fill", "linked.md", "plain.md", "twin.md"], "no half file is left");
        // With room again it works, for both kinds
        fs::remove_file(dir.path().join("fill")).unwrap();
        for n in names {
            assert!(matches!(write(&dir.path().join(n), b"short", Base::Version(hash(&old)), n).unwrap(), Written::Done(_)));
        }
        assert_eq!(fs::read(dir.path().join("twin.md")).unwrap(), b"short");
    }

    #[test]
    fn names_that_are_not_utf8_are_left_out() {
        use std::os::unix::ffi::OsStringExt;
        let (dir, ws) = folder(&[("a.md", "a")]);
        let bad = std::ffi::OsString::from_vec(b"caf\xe9".to_vec());
        fs::create_dir(ws.root.join(&bad)).unwrap();
        fs::write(ws.root.join(&bad).join("b.md"), "b").unwrap();
        let file = ws.root.join(std::ffi::OsString::from_vec(b"caf\xe9.md".to_vec()));
        fs::write(&file, "c").unwrap();
        assert_eq!(ws.walk("", 100).0.into_iter().map(|(f, _)| f.path).collect::<Vec<_>>(), ["a.md"]);
        assert_eq!(ws.relative(&file), None);
        // Such a file cannot be opened, and says why; a folder with such a name can
        let e = Workspace::file(&file).unwrap_err();
        assert!(e.code == Code::Outside && !e.detail.is_empty(), "{e:?}");
        let inner = Workspace::folder(&ws.root.join(&bad)).unwrap();
        assert!(matches!(write(&inner.for_writing("b.md").unwrap(), b"B", base("b"), "b.md").unwrap(), Written::Done(_)));
        apply(&inner, &[rm("b.md")], &trash_into(dir.path().join("bin"))).unwrap();
    }

    #[test]
    fn symbolic_links_do_not_lead_outside() {
        let (dir, ws) = folder(&[("a.md", "a"), (".git/config", "secret")]);
        fs::write(dir.path().join("secret.md"), "secret").unwrap();
        fs::create_dir(dir.path().join("elsewhere")).unwrap();
        symlink(dir.path().join("secret.md"), ws.root.join("out.md")).unwrap();
        symlink(dir.path().join("elsewhere"), ws.root.join("dir")).unwrap();
        symlink("nowhere.md", ws.root.join("dangling.md")).unwrap();
        symlink(".git/config", ws.root.join("inner.md")).unwrap();
        assert_eq!(ws.existing("out.md").unwrap_err().code, Code::Outside);
        assert_eq!(ws.for_writing("out.md").unwrap_err().code, Code::Outside);
        assert_eq!(ws.for_writing("dir/new.md").unwrap_err().code, Code::Outside);
        assert_eq!(ws.entry("dir/deep/new.md").unwrap_err().code, Code::Outside);
        assert_eq!(ws.existing("inner.md").unwrap_err().code, Code::Outside);
        assert!(ws.for_writing("dangling.md").is_err());
        let listed: Vec<String> = ws.walk("", 100).0.into_iter().map(|(f, _)| f.path).collect();
        assert_eq!(listed, ["a.md"]);
        // Deleting the link itself is fine and leaves its target alone
        apply(&ws, &[rm("out.md")], &trash_into(dir.path().join("bin"))).unwrap();
        assert_eq!(fs::read_to_string(dir.path().join("secret.md")).unwrap(), "secret");
    }
}

// --- What a window may touch -----------------------------------------------------------------------------------------

#[test]
fn paths_do_not_lead_outside() {
    let (dir, ws) = folder(&[("a.md", "a"), (".git/config", "x"), ("node_modules/m/README.md", "x")]);
    fs::write(dir.path().join("secret.md"), "secret").unwrap();
    for bad in [
        "../secret.md",
        "x/../../secret.md",
        "/etc/passwd",
        "",
        ".",
        "..",
        "a//b",
        "a/./b",
        ".git/config",
        ".git/hooks/pre-commit",
        "node_modules/m/README.md",
        "a\0b",
    ] {
        assert_eq!(ws.existing(bad).unwrap_err().code, Code::Outside, "{bad:?}");
        assert_eq!(ws.for_writing(bad).unwrap_err().code, Code::Outside, "{bad:?}");
        assert_eq!(ws.entry(bad).unwrap_err().code, Code::Outside, "{bad:?}");
    }
    assert!(apply(&ws, &[mv("a.md", "../b.md")], &|_| Ok(())).is_err());
    assert_eq!(ws.existing("missing.md").unwrap_err().code, Code::NotFound);
}

#[test]
fn a_single_file_opens_nothing_else() {
    let (_dir, all) = folder(&[("a.md", "a"), ("b.md", "b"), ("img/x.png", "p"), ("a/layout.json", "{}"), ("notes.txt", "n"), ("v.viz", "v")]);
    let ws = Workspace::file(&all.root.join("a.md")).unwrap();
    assert!(ws.existing("a.md").is_ok() && ws.for_writing("a.md").is_ok());
    for shown in ["img/x.png", "a/layout.json", "v.viz"] {
        assert!(ws.existing(shown).is_ok(), "{shown} is shown in the page");
        assert_eq!(ws.for_writing(shown).unwrap_err().code, Code::NotAllowed, "{shown} is not written");
        assert_eq!(ws.entry(shown).unwrap_err().code, Code::NotAllowed, "{shown} is not moved or deleted");
    }
    for other in ["b.md", "notes.txt"] {
        assert_eq!(ws.existing(other).unwrap_err().code, Code::NotAllowed, "{other}");
    }
}

#[test]
fn lists_without_the_unimportant_and_stops_at_a_limit() {
    let (_dir, ws) = folder(&[
        ("a.md", ""),
        ("b/c.md", ""),
        ("b/d/e.md", ""),
        (".hidden/x.md", ""),
        ("node_modules/y.md", ""),
        ("target/CACHEDIR.TAG", ""),
        ("target/z.md", ""),
        (".github/w.md", ""),
    ]);
    let names = |max| {
        let (found, cut) = ws.walk("", max);
        (found.into_iter().map(|(f, _)| f.path).collect::<Vec<_>>(), cut)
    };
    assert_eq!(
        names(100),
        (
            vec![".github".to_string(), "a.md".into(), "b".into(), "target".into(), ".github/w.md".into(), "b/c.md".into(), "b/d".into(), "b/d/e.md".into()],
            false
        )
    );
    assert_eq!(names(3), (vec![".github".to_string(), "a.md".into(), "b".into()], true), "the top of the folder first");
}

// --- Several changes in one step -------------------------------------------------------------------------------------

#[test]
fn applies_renames_with_the_changed_links() {
    let (_dir, ws) = folder(&[("a.md", "[b](b.md)"), ("b.md", "b"), ("b/layout.json", "{}")]);
    let versions = apply(&ws, &[mv("b.md", "sub/c.md"), mv("b", "sub/c"), put("a.md", "[b](sub/c.md)", Some("[b](b.md)"))], &|_| Ok(())).unwrap();
    assert_eq!(versions["a.md"], hex(&hash(b"[b](sub/c.md)")));
    assert_eq!(all_files(&ws.root), [("a.md".into(), "[b](sub/c.md)".into()), ("sub/c.md".into(), "b".into()), ("sub/c/layout.json".into(), "{}".into())]);
}

#[test]
fn takes_everything_back_if_one_change_fails() {
    let files = [("a.md", "a"), ("b.md", "b"), ("c.md", "c"), ("d/e.md", "e")];
    let (dir, ws) = folder(&files);
    let before = all_files(&ws.root);
    let bin = trash_into(dir.path().join("bin"));
    let cases: Vec<(Vec<Change>, Code)> = vec![
        (vec![mv("a.md", "new/deep/x.md"), put("b.md", "B", Some("b")), put("c.md", "C", Some("somebody else's"))], Code::Conflict),
        (vec![put("a.md", "A", Some("a")), put("fresh/f.md", "F", None), put("b.md", "B", None)], Code::Conflict),
        (vec![mv("d", "moved"), mv("moved/e.md", "a.md")], Code::Exists),
        (vec![rm("a.md"), rm("d"), rm("missing.md")], Code::NotFound),
        (vec![rm("b.md"), mv("a.md", "b.md"), put("c.md", "C", Some("x"))], Code::Conflict),
        (vec![mv("d", "d/inside")], Code::Exists),
        (vec![mv("a.md", "x.md"), put("../out.md", "x", None)], Code::Outside),
    ];
    for (changes, code) in cases {
        assert_eq!(apply(&ws, &changes, &bin).unwrap_err().code, code, "{changes:?}");
        assert_eq!(all_files(&ws.root), before, "{changes:?}");
        assert!(!ws.root.join("new").exists() && !ws.root.join("fresh").exists(), "folders made on the way are gone");
        assert!(!dir.path().join("bin").exists(), "nothing went to the trash");
    }
    // The trash refuses: the rename before it is taken back too
    let failed = apply(&ws, &[mv("a.md", "z.md"), rm("b.md")], &|_| Err("full".into())).unwrap_err();
    assert_eq!((failed.code, failed.detail.as_str()), (Code::Trash, "full"));
    assert_eq!(all_files(&ws.root), before);
}

#[test]
fn deletes_and_reuses_a_name_in_one_step() {
    let (dir, ws) = folder(&[("a.md", "a"), ("b.md", "b")]);
    apply(&ws, &[rm("b.md"), mv("a.md", "b.md")], &trash_into(dir.path().join("bin"))).unwrap();
    assert_eq!(all_files(&ws.root), [("b.md".into(), "a".into())]);
    assert_eq!(all_files(&dir.path().join("bin")).into_iter().map(|f| f.1).collect::<Vec<_>>(), ["b"]);
}

#[test]
fn rename_never_replaces() {
    let (_dir, ws) = folder(&[("a.md", "a"), ("b.md", "b")]);
    assert_eq!(apply(&ws, &[mv("a.md", "b.md")], &|_| Ok(())).unwrap_err().code, Code::Exists);
    assert_eq!(all_files(&ws.root).len(), 2);
}

#[test]
fn images_are_replaced() {
    let (_dir, ws) = folder(&[]);
    let p = ws.for_writing("Page/x.png").unwrap();
    write_raw(&p, &[1, 2], "Page/x.png").unwrap();
    write_raw(&p, &[3], "Page/x.png").unwrap();
    assert_eq!(fs::read(p).unwrap(), [3]);
}

/// Asking the Finder instead would wait here for a permission nobody gives. Only in the workflow, it fills the real trash.
#[cfg(target_os = "macos")]
#[test]
fn the_trash_needs_no_permission() {
    if std::env::var_os("CI").is_none() {
        return println!("skipped: not in CI");
    }
    let home = PathBuf::from(std::env::var_os("HOME").unwrap());
    let dir = tempfile::tempdir_in(home).unwrap();
    let p = dir.path().join("dyadox-trash-test.md");
    fs::write(&p, "x").unwrap();
    dyadox_desktop::apply::system_trash(std::slice::from_ref(&p)).unwrap();
    assert!(!p.exists());
}

#[test]
fn a_text_that_was_given_up_is_not_written() {
    let (_dir, ws) = folder(&[("a.md", "old")]);
    // Given up while the new file is being finished: asked only right before it would take the place of the old one
    let gave_up = std::cell::Cell::new(0);
    let dropped = || {
        gave_up.set(gave_up.get() + 1);
        assert_eq!(fs::read_dir(&ws.root).unwrap().count(), if gave_up.get() == 1 { 2 } else { 1 });
        true
    };
    assert_eq!(write_unless(&ws.root.join("a.md"), b"new", base("old"), "a.md", &dropped).unwrap_err().code, Code::Dropped);
    assert_eq!(write_unless(&ws.root.join("b.md"), b"new", Base::New, "b.md", &|| true).unwrap_err().code, Code::Dropped);
    assert_eq!(all_files(&ws.root), [("a.md".into(), "old".into())], "and nothing is left behind");
}

#[test]
fn cleans_up_only_what_is_surely_its_own() {
    let names = [".dyadox-a1B2c3.tmp", ".dyadox-a1B2c3.tmp.old", ".dyadox-12-0-note.md", ".dyadox-notes.tmp", ".dyadox-a-b_c3.tmp", "x.dyadox-a1B2c3.tmp"];
    let (_dir, ws) = folder(&names.map(|n| (n, "x")));
    fs::create_dir(ws.root.join(".dyadox-folder.tmp")).unwrap();
    let day = std::time::Duration::from_secs(24 * 60 * 60);
    let now = std::time::SystemTime::now();
    sweep(&ws.root, now + day / 2);
    assert_eq!(all_files(&ws.root).len(), names.len(), "somebody may still be writing it");
    sweep(&ws.root, now + day * 2);
    let mut left: Vec<String> = names[1..].iter().map(|n| n.to_string()).collect();
    left.sort();
    assert_eq!(all_files(&ws.root).into_iter().map(|f| f.0).collect::<Vec<_>>(), left);
    assert!(ws.root.join(".dyadox-folder.tmp").is_dir());
}
