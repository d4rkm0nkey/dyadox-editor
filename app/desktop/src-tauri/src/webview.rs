//! What the web view would do by itself and must not: leave the app, and throw the page away with "Reload".
//! The interface catches links and keys before that (desktop/webview.ts); this is what holds if it misses one.
use crate::windows::{app_url, is_app};
use tauri::webview::PageLoadEvent;
use tauri::{Url, WebviewWindow, WebviewWindowBuilder};

/// The page every window shows. Another address of the app would load it anew, without what was typed.
#[cfg_attr(windows, allow(dead_code))]
fn is_page(url: &Url) -> bool {
    is_app(url) && matches!(url.path(), "" | "/" | "/index.html")
}

/// Windows asks here only for the window itself, Linux and macOS also for every frame in it, such as a video or a web panel,
/// and without saying which it is. There `guard` keeps the window.
pub fn may_load(url: &Url) -> bool {
    if cfg!(windows) {
        return is_page(url);
    }
    // On Linux an empty page comes at once, before `guard` could stop it; no frame here asks for one by its address
    !(cfg!(target_os = "linux") && url.as_str() == "about:blank")
        && (is_app(url) || matches!(url.scheme(), "https" | "about" | "blob" | "data" | crate::protocol::SCHEME))
}

/// The last net: a window that left all the same comes back.
pub fn come_back<'a, M: tauri::Manager<tauri::Wry>>(builder: WebviewWindowBuilder<'a, tauri::Wry, M>) -> WebviewWindowBuilder<'a, tauri::Wry, M> {
    builder.on_page_load(|window, load| {
        if load.event() == PageLoadEvent::Started && !is_app(load.url()) {
            let _ = window.navigate(app_url());
        }
    })
}

#[cfg(target_os = "linux")]
pub fn guard(window: &WebviewWindow) {
    use webkit2gtk::{
        ContextMenuExt, ContextMenuItemExt, LoadEvent, PolicyDecisionExt, PolicyDecisionType, ResponsePolicyDecision, ResponsePolicyDecisionExt, URIRequestExt,
        WebViewExt, glib::object::Cast,
    };
    let leaves = |uri: Option<webkit2gtk::glib::GString>| uri.is_some_and(|u| !Url::parse(&u).is_ok_and(|u| is_page(&u)));
    let _ = window.with_webview(move |w| {
        let view = w.inner();
        // Only the window itself reports loading. Stopped here, nothing of the page is lost.
        view.connect_load_changed(move |view, event| {
            if matches!(event, LoadEvent::Started | LoadEvent::Redirected) && leaves(view.uri()) {
                view.stop_loading();
            }
        });
        view.connect_decide_policy(move |_, decision, kind| {
            let refused = kind == PolicyDecisionType::Response
                && decision
                    .downcast_ref::<ResponsePolicyDecision>()
                    .is_some_and(|d| d.is_main_frame_main_resource() && leaves(d.request().and_then(|r| r.uri())));
            if refused {
                decision.ignore();
            }
            refused
        });
        view.connect_context_menu(|_, menu, _, _| {
            for item in menu.items() {
                if !item.is_separator() && item.submenu().is_none() && !stays_in_menu(item.stock_action()) {
                    menu.remove(&item);
                }
            }
            // Separators at the edges or in a row
            let mut before_is_separator = true;
            for item in menu.items() {
                if item.is_separator() && before_is_separator {
                    menu.remove(&item);
                } else {
                    before_is_separator = item.is_separator();
                }
            }
            if let Some(last) = menu.last().filter(|i| i.is_separator()) {
                menu.remove(&last);
            }
            menu.n_items() == 0 // true: no menu at all
        });
    });
}

/// Editing, copying and playing. Not: reload, back, open here, download, and whatever a new version adds.
#[cfg(target_os = "linux")]
fn stays_in_menu(action: webkit2gtk::ContextMenuAction) -> bool {
    use webkit2gtk::ContextMenuAction::*;
    matches!(
        action,
        Copy | Cut
            | Paste
            | PasteAsPlainText
            | Delete
            | SelectAll
            | CopyLinkToClipboard
            | CopyImageToClipboard
            | CopyImageUrlToClipboard
            | CopyVideoLinkToClipboard
            | CopyAudioLinkToClipboard
            | InputMethods
            | Unicode
            | InsertEmoji
            | SpellingGuess
            | NoGuessesFound
            | IgnoreSpelling
            | LearnSpelling
            | IgnoreGrammar
            | FontMenu
            | Bold
            | Italic
            | Underline
            | Outline
            | ToggleMediaControls
            | ToggleMediaLoop
            | EnterVideoFullscreen
            | MediaPlay
            | MediaPause
            | MediaMute
    )
}

/// WKWebView names the frame only to its navigation delegate, and Tauri does not pass it on. So its delegate gets one in
/// front that refuses this one case and hands everything else over.
#[cfg(target_os = "macos")]
pub fn guard(window: &WebviewWindow) {
    use macos::Guard;
    use objc2::runtime::ProtocolObject;
    use objc2_web_kit::WKWebView;
    let _ = window.with_webview(|w| {
        let Some(mtm) = objc2::MainThreadMarker::new() else { return };
        // SAFETY: on macOS Tauri hands out the WKWebView, which lives as long as this call at least
        let view = unsafe { &*w.inner().cast::<WKWebView>() };
        let Some(before) = (unsafe { view.navigationDelegate() }) else { return };
        let guard = Guard::new(before, mtm);
        unsafe { view.setNavigationDelegate(Some(ProtocolObject::from_ref(&*guard))) };
        // The web view does not hold its delegate. There is one per window, so it may stay until the app ends.
        std::mem::forget(guard);
    });
}

#[cfg(target_os = "macos")]
mod macos {
    use super::is_page;
    use block2::DynBlock;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject, Sel};
    use objc2::{DefinedClass, MainThreadMarker, MainThreadOnly, define_class, msg_send};
    use objc2_web_kit::{WKNavigationAction, WKNavigationActionPolicy, WKNavigationDelegate, WKWebView};
    use tauri::Url;

    pub struct Ivars {
        next: Retained<ProtocolObject<dyn WKNavigationDelegate>>,
    }

    define_class!(
        // SAFETY: NSObject has no rules for subclasses, and this one has no Drop
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "DyadoxNavigationGuard"]
        #[ivars = Ivars]
        pub struct Guard;

        unsafe impl NSObjectProtocol for Guard {}

        unsafe impl WKNavigationDelegate for Guard {
            #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
            fn decide(&self, view: &WKWebView, action: &WKNavigationAction, answer: &DynBlock<dyn Fn(WKNavigationActionPolicy)>) {
                // No target frame: a window of its own, which Tauri refuses
                let main = unsafe { action.targetFrame() }.is_some_and(|f| unsafe { f.isMainFrame() });
                let url = unsafe { action.request() }.URL().and_then(|u| u.absoluteString()).map(|u| u.to_string());
                if main && !url.is_some_and(|u| Url::parse(&u).is_ok_and(|u| is_page(&u))) {
                    answer.call((WKNavigationActionPolicy::Cancel,));
                    return;
                }
                let next = &self.ivars().next;
                let _: () = unsafe { msg_send![&**next, webView: view, decidePolicyForNavigationAction: action, decisionHandler: answer] };
            }
        }

        impl Guard {
            #[unsafe(method(respondsToSelector:))]
            fn responds(&self, selector: Sel) -> bool {
                let own: bool = unsafe { msg_send![super(self), respondsToSelector: selector] };
                own || unsafe { msg_send![&*self.ivars().next, respondsToSelector: selector] }
            }

            #[unsafe(method(forwardingTargetForSelector:))]
            fn forward(&self, _selector: Sel) -> *const AnyObject {
                let next: &AnyObject = self.ivars().next.as_ref();
                next
            }
        }
    );

    impl Guard {
        pub fn new(next: Retained<ProtocolObject<dyn WKNavigationDelegate>>, mtm: MainThreadMarker) -> Retained<Self> {
            let this = Self::alloc(mtm).set_ivars(Ivars { next });
            // SAFETY: init of NSObject
            unsafe { msg_send![super(this), init] }
        }
    }
}

#[cfg(windows)]
pub fn guard(_window: &WebviewWindow) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_page_itself_is_loaded_in_a_window() {
        let ok = |u: &str| is_page(&u.parse().unwrap());
        assert!(ok("tauri://localhost/index.html#/a.md") && ok("tauri://localhost/") && ok("http://tauri.localhost/index.html"));
        for bad in [
            "tauri://localhost/Other.md",
            "https://example.com/",
            "about:blank",
            "data:text/html,x",
            "dyadox-file://localhost/k/a.md",
            "http://tauri.localhost.evil.test/",
        ] {
            assert!(!ok(bad), "{bad}");
        }
    }
}
