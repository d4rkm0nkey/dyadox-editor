//! Colors of the parts around the page: they belong to the theme chosen in the app, which may differ from the system's.
use tauri::webview::Color;
use tauri::{AppHandle, Manager, Theme};

pub fn is_dark(app: &AppHandle, setting: Option<Theme>) -> bool {
    match setting {
        Some(theme) => theme == Theme::Dark,
        None => system_is_dark(app),
    }
}

fn system_is_dark(app: &AppHandle) -> bool {
    if let Some(w) = app.webview_windows().values().next() {
        return w.theme().is_ok_and(|t| t == Theme::Dark);
    }
    #[cfg(target_os = "linux")]
    {
        use gtk::prelude::GtkSettingsExt;
        gtk::Settings::default().is_some_and(|s| s.is_gtk_application_prefer_dark_theme() || s.gtk_theme_name().is_some_and(|n| n.ends_with("-dark")))
    }
    #[cfg(not(target_os = "linux"))]
    false
}

/// The color of the frame (--ui-frame), so that nothing flashes before the page is there.
pub const fn color(dark: bool) -> Color {
    if dark { Color(17, 17, 21, 255) } else { Color(239, 239, 251, 255) }
}

/// GTK paints the menu bar without a background of its own on the color of the window, but its text in the color of the
/// system's theme: dark on dark if the two differ. So the bar gets both from here. Call it on the main thread.
#[cfg(target_os = "linux")]
pub fn dress(app: &AppHandle, setting: Option<Theme>) {
    use gtk::prelude::CssProviderExt;
    thread_local!(static STYLE: gtk::CssProvider = gtk::CssProvider::new());
    let dark = is_dark(app, setting);
    let Color(r, g, b, _) = color(dark);
    let (text, hover) = if dark { ("#e8e9eb", "rgba(255,255,255,.1)") } else { ("#16181d", "rgba(0,0,0,.07)") };
    let css = format!(
        "menubar {{ background: rgb({r},{g},{b}); border: 0; box-shadow: none; }} \
         menubar > menuitem {{ color: {text}; text-shadow: none; }} \
         menubar > menuitem:hover {{ color: {text}; background: {hover}; box-shadow: none; }}"
    );
    STYLE.with(|style| {
        if let Err(e) = style.load_from_data(css.as_bytes()) {
            eprintln!("dyadox-desktop: style: {e}");
        }
        if let Some(screen) = gtk::gdk::Screen::default() {
            gtk::StyleContext::add_provider_for_screen(&screen, style, gtk::STYLE_PROVIDER_PRIORITY_USER);
        }
    });
}

#[cfg(not(target_os = "linux"))]
pub fn dress(_: &AppHandle, _: Option<Theme>) {}
