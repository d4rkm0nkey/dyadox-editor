//! Who may close when. A window with text is asked first: its interface saves and answers. Everything here belongs to one
//! window and one attempt to close it, so that an answer of one window says nothing about another, and a clock started for
//! an earlier attempt nothing about a later one. It does not depend on the list of open files: a window that is missing
//! there is still asked.
use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard};

#[derive(Debug, Default)]
struct Window {
    /// Saved, or closed on purpose without saving.
    may_close: bool,
    /// The attempt that has had no sign of life yet.
    waiting: Option<u64>,
    /// The native question is on the screen.
    asked_natively: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Ask {
    /// Nothing can be lost.
    Close,
    /// Its interface has to answer; with a number, somebody has to look later whether it did (`is_silent`).
    Wait(Option<u64>),
}

#[derive(Default)]
pub struct Closing {
    /// Only windows whose interface runs. Before that nobody can have typed.
    windows: Mutex<BTreeMap<String, Window>>,
    attempts: std::sync::atomic::AtomicU64,
}

impl Closing {
    fn lock(&self) -> MutexGuard<'_, BTreeMap<String, Window>> {
        self.windows.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The interface runs. Also after it was loaded again: whatever was asked before does not count any more.
    pub fn ready(&self, label: &str) {
        self.lock().insert(label.into(), Window::default());
    }

    /// The person wants to close the window.
    pub fn ask(&self, label: &str) -> Ask {
        let mut windows = self.lock();
        let Some(w) = windows.get_mut(label).filter(|w| !w.may_close) else {
            return Ask::Close;
        };
        if w.asked_natively || w.waiting.is_some() {
            return Ask::Wait(None);
        }
        let attempt = self.attempts.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        w.waiting = Some(attempt);
        Ask::Wait(Some(attempt))
    }

    /// The interface answers, so it is alive, whatever it says.
    pub fn answered(&self, label: &str) {
        if let Some(w) = self.lock().get_mut(label) {
            w.waiting = None;
        }
    }

    /// Has the interface not said anything since this attempt? If so, the native question is due, once.
    pub fn is_silent(&self, label: &str, attempt: u64) -> bool {
        match self.lock().get_mut(label) {
            Some(w) if w.waiting == Some(attempt) && !w.asked_natively => {
                w.asked_natively = true;
                true
            }
            _ => false,
        }
    }

    /// The native question is gone.
    pub fn kept(&self, label: &str) {
        if let Some(w) = self.lock().get_mut(label) {
            (w.waiting, w.asked_natively) = (None, false);
        }
    }

    pub fn allow(&self, label: &str) {
        if let Some(w) = self.lock().get_mut(label) {
            w.may_close = true;
        }
    }

    /// Is this window as good as gone?
    pub fn is_leaving(&self, label: &str) -> bool {
        self.lock().get(label).is_some_and(|w| w.may_close)
    }

    pub fn closed(&self, label: &str) {
        self.lock().remove(label);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn attempt(c: &Closing, label: &str) -> u64 {
        match c.ask(label) {
            Ask::Wait(Some(n)) => n,
            other => panic!("{label}: {other:?}"),
        }
    }

    #[test]
    fn a_window_that_answered_is_not_called_silent() {
        let c = Closing::default();
        assert_eq!(c.ask("a"), Ask::Close, "nothing is loaded in it yet");
        c.ready("a");
        let first = attempt(&c, "a");
        c.answered("a"); // asks the person, who keeps it open
        c.answered("a");
        assert!(!c.is_silent("a", first), "kept open within the time");
        // The clock of the first attempt says nothing about the second
        let second = attempt(&c, "a");
        assert!(!c.is_silent("a", first));
        assert!(c.is_silent("a", second));
        assert!(!c.is_silent("a", second), "asked only once");
        assert_eq!(c.ask("a"), Ask::Wait(None), "the question is on the screen already");
        c.kept("a");
        assert!(matches!(c.ask("a"), Ask::Wait(Some(_))));
    }

    #[test]
    fn windows_do_not_answer_for_each_other() {
        let c = Closing::default();
        c.ready("a");
        c.ready("b");
        let (a, b) = (attempt(&c, "a"), attempt(&c, "b"));
        c.answered("a");
        assert!(!c.is_silent("a", a));
        assert!(c.is_silent("b", b), "only the other one answered");
        c.allow("a");
        assert_eq!((c.ask("a"), c.is_leaving("a"), c.is_leaving("b")), (Ask::Close, true, false));
        // The same name again, for a new window
        c.closed("a");
        c.ready("a");
        assert!(matches!(c.ask("a"), Ask::Wait(Some(n)) if n != a));
    }
}
