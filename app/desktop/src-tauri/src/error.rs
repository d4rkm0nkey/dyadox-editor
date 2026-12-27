//! Errors for the interface: a fixed code, which it translates (desktop/i18n/messages.ts), and what it is about.
use serde::Serialize;
use std::io;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Code {
    /// The file or folder does not exist (any more).
    NotFound,
    /// There is already something with this name.
    Exists,
    /// The path leaves what the person opened, or names a hidden folder such as .git.
    Outside,
    /// The file was changed by someone else since it was read.
    Conflict,
    /// The file or folder may only be read.
    ReadOnly,
    /// The file exists, but this person may not read it.
    NoAccess,
    /// The whole folder is not there, e.g. a drive that was pulled out: nobody knows whether the file exists.
    Gone,
    /// Too large to edit.
    TooLarge,
    /// No space left on the disk, or no quota.
    Full,
    /// Not written any more: the person gave the text up while it was on its way.
    Dropped,
    /// Could not be moved to the trash.
    Trash,
    /// Not possible with this window, e.g. writing another file while only one is open.
    NotAllowed,
    /// Everything else; `detail` has the text of the system.
    Io,
}

#[derive(Debug, Clone, Serialize)]
pub struct Fail {
    pub code: Code,
    /// Path as the interface names it.
    pub path: String,
    pub detail: String,
}

pub type Result<T> = std::result::Result<T, Fail>;

impl Fail {
    pub fn new(code: Code, path: impl Into<String>) -> Self {
        Fail { code, path: path.into(), detail: String::new() }
    }

    pub fn detail(mut self, detail: impl ToString) -> Self {
        self.detail = detail.to_string();
        self
    }

    pub fn io(path: impl Into<String>, e: io::Error) -> Self {
        let code = match e.kind() {
            io::ErrorKind::NotFound => Code::NotFound,
            io::ErrorKind::AlreadyExists | io::ErrorKind::DirectoryNotEmpty => Code::Exists,
            io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => Code::ReadOnly,
            io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => Code::Full,
            _ => Code::Io,
        };
        Fail::new(code, path).detail(e)
    }
}

impl std::fmt::Display for Fail {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{:?} {} {}", self.code, self.path, self.detail)
    }
}

/// `result.at(path)`: an I/O error with the path the interface knows.
pub trait At<T> {
    fn at(self, path: &str) -> Result<T>;
}

impl<T> At<T> for io::Result<T> {
    fn at(self, path: &str) -> Result<T> {
        self.map_err(|e| Fail::io(path, e))
    }
}
