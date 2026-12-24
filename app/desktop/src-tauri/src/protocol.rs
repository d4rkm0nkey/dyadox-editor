//! `dyadox-file://localhost/<key>/<path>`: images, videos and attachments of the open file or folder. Which one is meant
//! follows from the window that asks, so a page can only reach what its own window has open.
//!
//! A page can hold a foreign one (a web panel), and that asks from the same window. Two things keep it out: only the
//! app's own origin may ask as such, and an <img> or <video>, which names no origin, needs an address with the key, which
//! only the app knows. Without the key a foreign page could still learn which pictures exist and how large they are.
use crate::error::Code;
use crate::workspace::Workspace;
use percent_encoding::percent_decode_str;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::sync::LazyLock;
use tauri::http::{Method, Request, Response, StatusCode, header};

pub const SCHEME: &str = "dyadox-file";

/// Longest piece of an answer to a range request; a player asks for the next one.
const MAX_PIECE: u64 = 8 * 1024 * 1024;
/// A whole file is held in memory for the web view.
const MAX_WHOLE: u64 = 512 * 1024 * 1024;

fn mime(path: &str) -> &'static str {
    let ext = path.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "svg" => "image/svg+xml",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "ogv" => "video/ogg",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        "pdf" => "application/pdf",
        "txt" | "md" | "markdown" | "mdown" | "mkd" | "viz" | "csv" | "json" | "yaml" | "yml" | "html" | "htm" | "js" | "css" | "xml" => {
            "text/plain; charset=utf-8"
        }
        _ => "application/octet-stream",
    }
}

/// New with every start, never written down.
static KEY: LazyLock<String> = LazyLock::new(|| {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).expect("random numbers of the system");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
});

/// What every address of a file starts with; the interface gets it with its first call.
pub fn base() -> String {
    let host = if cfg!(windows) { "http://dyadox-file.localhost" } else { "dyadox-file://localhost" };
    format!("{host}/{}/", *KEY)
}

/// The page of the app itself.
fn is_own(origin: &str) -> bool {
    let app = if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" };
    origin == app || (cfg!(debug_assertions) && !cfg!(test) && origin.starts_with("http://localhost:"))
}

/// The path in the address, decoded. None without the key.
pub fn path_of(uri: &str) -> Option<String> {
    let rest = uri.split_once("://")?.1;
    let path = rest.split_once('/')?.1.strip_prefix(KEY.as_str())?.strip_prefix('/')?.split(['?', '#']).next()?;
    percent_decode_str(path).decode_utf8().ok().map(|p| p.into_owned())
}

/// `bytes=a-b`, `bytes=a-` or `bytes=-n` as first and last byte. None: no usable range, send everything. Err: outside.
fn range(value: &str, size: u64) -> Result<Option<(u64, u64)>, ()> {
    let Some((a, b)) = value.strip_prefix("bytes=").and_then(|r| r.split_once('-')).filter(|(_, b)| !b.contains(',')) else {
        return Ok(None);
    };
    let (first, last) = match (a.trim().parse::<u64>(), b.trim().parse::<u64>()) {
        (Ok(a), Ok(b)) if a <= b => (a, b.min(size.saturating_sub(1))),
        (Ok(a), Err(_)) if b.trim().is_empty() => (a, size.saturating_sub(1)),
        (Err(_), Ok(n)) if a.trim().is_empty() && n > 0 => (size.saturating_sub(n), size.saturating_sub(1)),
        _ => return Ok(None),
    };
    if first >= size { Err(()) } else { Ok(Some((first, last.min(first + MAX_PIECE - 1)))) }
}

pub fn answer(ws: Option<Workspace>, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let origin = request.headers().get(header::ORIGIN).map(|o| o.to_str().unwrap_or("null"));
    let base = |status: StatusCode| {
        let answer = Response::builder()
            .status(status)
            // Whatever a file contains: opened on its own it runs no script, loads nothing and has no origin
            .header(
                header::CONTENT_SECURITY_POLICY,
                "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self' dyadox-file:; font-src data:; \
                 frame-ancestors tauri://localhost http://tauri.localhost",
            )
            .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
            .header(header::CACHE_CONTROL, "no-store")
            .header(header::VARY, "Origin")
            .header(header::ACCEPT_RANGES, "bytes");
        // Only the app itself may read the bytes (copying an image, exporting a diagram). Never `null`: that is the origin
        // of every sandboxed frame, also of one a foreign page makes.
        match origin {
            Some(o) if is_own(o) => answer.header(header::ACCESS_CONTROL_ALLOW_ORIGIN, o),
            _ => answer,
        }
    };
    let empty = |status| base(status).body(Vec::new()).expect("valid headers");
    if *request.method() != Method::GET && *request.method() != Method::HEAD {
        return empty(StatusCode::METHOD_NOT_ALLOWED);
    }
    if origin.is_some_and(|o| !is_own(o)) {
        return empty(StatusCode::FORBIDDEN);
    }
    let Some(rel) = path_of(&request.uri().to_string()) else {
        return empty(StatusCode::FORBIDDEN);
    };
    let Some(ws) = ws else {
        return empty(StatusCode::NOT_FOUND);
    };
    let path = match ws.existing(&rel) {
        Ok(p) if p.is_file() => p,
        Err(e) if matches!(e.code, Code::Outside | Code::NotAllowed) => {
            return empty(StatusCode::FORBIDDEN);
        }
        _ => return empty(StatusCode::NOT_FOUND),
    };
    let Ok(mut file) = File::open(&path) else {
        return empty(StatusCode::FORBIDDEN);
    };
    let size = file.metadata().map(|m| m.len()).unwrap_or(0);
    let asked = request.headers().get(header::RANGE).and_then(|v| v.to_str().ok()).unwrap_or("");
    let (status, first, length) = match range(asked, size) {
        Err(()) => {
            return base(StatusCode::RANGE_NOT_SATISFIABLE).header(header::CONTENT_RANGE, format!("bytes */{size}")).body(Vec::new()).expect("valid headers");
        }
        Ok(Some((a, b))) => (StatusCode::PARTIAL_CONTENT, a, b - a + 1),
        Ok(None) if size > MAX_WHOLE => return empty(StatusCode::PAYLOAD_TOO_LARGE),
        Ok(None) => (StatusCode::OK, 0, size),
    };
    let mut bytes = Vec::new();
    if *request.method() == Method::GET && (file.seek(SeekFrom::Start(first)).is_err() || file.take(length).read_to_end(&mut bytes).is_err()) {
        return empty(StatusCode::NOT_FOUND);
    }
    let mut answer = base(status).header(header::CONTENT_TYPE, mime(&rel)).header(header::CONTENT_LENGTH, length);
    if status == StatusCode::PARTIAL_CONTENT {
        answer = answer.header(header::CONTENT_RANGE, format!("bytes {first}-{}/{size}", first + length - 1));
    }
    answer.body(bytes).expect("valid headers")
}

/// May the system open this file with its program? Only what cannot run anything; everything else is shown in the
/// file manager, where the person decides.
pub fn opens_safely(path: &str) -> bool {
    let kind = mime(path);
    (kind.starts_with("image/") && kind != "image/svg+xml") || kind.starts_with("video/") || kind.starts_with("audio/") || kind == "application/pdf"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ranges() {
        assert_eq!(range("bytes=0-1", 10), Ok(Some((0, 1))));
        assert_eq!(range("bytes=4-", 10), Ok(Some((4, 9))));
        assert_eq!(range("bytes=-3", 10), Ok(Some((7, 9))));
        assert_eq!(range("bytes=2-99", 10), Ok(Some((2, 9))));
        assert_eq!(range("bytes=10-", 10), Err(()));
        assert_eq!(range("", 10), Ok(None));
        assert_eq!(range("bytes=0-", MAX_PIECE * 3), Ok(Some((0, MAX_PIECE - 1))));
    }

    #[test]
    fn answers_only_from_the_open_folder() {
        let dir = tempfile::tempdir().unwrap();
        let docs = dir.path().join("docs");
        std::fs::create_dir_all(docs.join(".git")).unwrap();
        std::fs::write(docs.join("a b.svg"), "<svg/>").unwrap();
        std::fs::write(docs.join(".git/config"), "secret").unwrap();
        std::fs::write(dir.path().join("secret.txt"), "secret").unwrap();
        let get = |path: &str, range: Option<&str>| {
            let mut r = Request::builder().uri(format!("{}{path}", base()));
            if let Some(range) = range {
                r = r.header(header::RANGE, range);
            }
            answer(Some(Workspace::folder(&docs).unwrap()), &r.body(Vec::new()).unwrap())
        };
        let ok = get("a%20b.svg?v=2", None);
        assert_eq!((ok.status(), ok.body().as_slice()), (StatusCode::OK, b"<svg/>".as_slice()));
        assert_eq!(ok.headers()[header::CONTENT_TYPE], "image/svg+xml");
        assert_eq!(ok.headers()[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        assert!(ok.headers()[header::CONTENT_SECURITY_POLICY].to_str().unwrap().starts_with("sandbox; default-src 'none'"));
        let part = get("a%20b.svg", Some("bytes=1-3"));
        assert_eq!((part.status(), part.body().as_slice()), (StatusCode::PARTIAL_CONTENT, b"svg".as_slice()));
        assert_eq!(part.headers()[header::CONTENT_RANGE], "bytes 1-3/6");
        for outside in ["../secret.txt", "%2e%2e/secret.txt", "%2E%2E%2Fsecret.txt", ".git/config", "/etc/passwd", "%2Fetc/passwd"] {
            assert_eq!(get(outside, None).status(), StatusCode::FORBIDDEN, "{outside}");
        }
        assert_eq!(get("missing.png", None).status(), StatusCode::NOT_FOUND);
    }
    /// A foreign page in a web panel, or a sandboxed frame it makes, reads nothing, whatever kind of file it asks for.
    #[test]
    fn answers_only_the_app() {
        let dir = tempfile::tempdir().unwrap();
        let files = ["a.md", "notes.md", "data.json", "x.png", "x.pdf", "v.viz", "a/layout.json", "s.svg"];
        std::fs::create_dir(dir.path().join("a")).unwrap();
        for f in files {
            std::fs::write(dir.path().join(f), "secret").unwrap();
        }
        let own = if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" };
        let ask = |ws: Workspace, address: String, origin: Option<&str>| {
            let mut r = Request::builder().uri(address);
            if let Some(o) = origin {
                r = r.header(header::ORIGIN, o);
            }
            answer(Some(ws), &r.body(Vec::new()).unwrap())
        };
        let allowed = |r: &Response<Vec<u8>>| r.headers().get(header::ACCESS_CONTROL_ALLOW_ORIGIN).map(|o| o.to_str().unwrap().to_string());
        for (ws, single) in [(Workspace::folder(dir.path()).unwrap(), false), (Workspace::file(&dir.path().join("a.md")).unwrap(), true)] {
            for f in files {
                let address = format!("{}{f}", base());
                for foreign in ["null", "https://evil.test", "tauri://evil", "https://tauri.localhost", "tauri://localhost.evil.test", "http://localhost:5190"]
                {
                    let r = ask(ws.clone(), address.clone(), Some(foreign));
                    assert_eq!((r.status(), r.body().len(), allowed(&r)), (StatusCode::FORBIDDEN, 0, None), "{f} for {foreign}");
                }
                // An element of the app names no origin: shown, but no script may read it
                let shown = !single || !matches!(f, "notes.md" | "data.json");
                let status = if shown { StatusCode::OK } else { StatusCode::FORBIDDEN };
                let r = ask(ws.clone(), address.clone(), None);
                assert_eq!((r.status(), allowed(&r)), (status, None), "{f} without an origin");
                let r = ask(ws.clone(), address, Some(own));
                assert_eq!((r.status(), allowed(&r).as_deref()), (status, Some(own)), "{f} for the app");
                // Without the key there is no answer, with an origin or without
                for origin in [None, Some(own)] {
                    for key in [String::new(), "0".repeat(32) + "/", KEY[..31].to_string() + "/"] {
                        let guessed = base().replace(&format!("{}/", *KEY), &key) + f;
                        let r = ask(ws.clone(), guessed, origin);
                        assert_eq!((r.status(), r.body().len()), (StatusCode::FORBIDDEN, 0), "{f} with the key {key:?}");
                    }
                }
            }
        }
    }
}
