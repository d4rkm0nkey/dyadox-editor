//! The desktop app: Rust reads and writes the files the person opened and watches them; the editor (app/src) runs in
//! the web view of the system and reaches them only through the commands here. Overview: desktop/README.md.
pub mod apply;
pub mod busy;
mod closing;
mod commands;
pub mod error;
mod frame;
mod menu;
mod messages;
mod prefs;
mod protocol;
pub mod watch;
mod webview;
mod windows;
pub mod workspace;
pub mod write;

use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::time::Instant;
use tauri::{DragDropEvent, Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_window_state::StateFlags;
use windows::{Early, START, Windows};

/// Moment of the start, to measure how long a window takes (DYADOX_TIMING=1).
pub struct Started(Instant);

impl Started {
    fn report(&self, label: &str) {
        if std::env::var_os("DYADOX_TIMING").is_some() {
            println!("ready {label} {}", self.0.elapsed().as_millis());
        }
    }
}

/// Where it was called. An AppImage changes the folder before it starts this program.
fn called_in() -> PathBuf {
    let here = std::env::current_dir().unwrap_or_default();
    windows::original_folder(&here, &std::env::current_exe().unwrap_or_default(), |name| std::env::var_os(name).map(PathBuf::from)).unwrap_or(here)
}

/// Starts itself again with arguments that a running app understands as well, if they are not (windows::plain_arguments).
/// Same process, same id.
fn start_plain(args: &[OsString]) {
    #[cfg(unix)]
    if let Some((plain, program)) =
        windows::plain_arguments(args, &called_in(), called_in() != std::env::current_dir().unwrap_or_default()).zip(std::env::current_exe().ok())
    {
        use std::os::unix::process::CommandExt;
        let e = std::process::Command::new(program).args(plain).exec();
        eprintln!("dyadox-desktop: {e}"); // goes on as it is; only a running app would not find the file
    }
    #[cfg(not(unix))]
    let _ = args;
}

pub fn run() {
    let started = Started(Instant::now());
    // Never `args`: it panics if a name is not UTF-8
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    if let Some(answer) = answer_of(args.first().and_then(|a| a.to_str())) {
        println!("{answer}");
        return;
    }
    start_plain(&args);
    let app = tauri::Builder::default()
        // First of all plugins: a second start hands over its files and ends here
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            let app = app.clone();
            let paths = windows::paths_of(args.into_iter().skip(1).map(OsString::from), &PathBuf::from(cwd));
            // Not on the thread of the call: it answers the second process, which ends only then
            tauri::async_runtime::spawn_blocking(move || match app.state::<Early>().arrive(paths) {
                None => {} // opened as soon as this start is through
                Some(paths) if paths.is_empty() => front(&app),
                Some(paths) => windows::open_paths(&app, &paths),
            });
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .plugin(
            tauri_plugin_window_state::Builder::new()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .with_filename("windows.json")
                .build(),
        )
        .register_asynchronous_uri_scheme_protocol(protocol::SCHEME, |ctx, request, responder| {
            let ws = ctx.app_handle().state::<Windows>().watched(ctx.webview_label()).map(|w| w.ws.clone());
            tauri::async_runtime::spawn_blocking(move || responder.respond(protocol::answer(ws, &request)));
        })
        .invoke_handler(tauri::generate_handler![
            commands::boot,
            commands::ready,
            commands::choose,
            commands::open_recent,
            commands::forget_recent,
            commands::set_restore,
            commands::list_files,
            commands::show_neighbours,
            commands::read_text,
            commands::read_texts,
            commands::write_text,
            commands::write_raw,
            commands::remove,
            commands::rename,
            commands::apply,
            commands::mkdir,
            commands::watch,
            commands::opened,
            commands::open_parent,
            commands::drop_changes,
            commands::reveal,
            commands::open_link,
            commands::save_as,
            commands::close_answer,
            commands::load_prefs,
            commands::save_prefs,
            commands::load_keys,
            commands::save_keys,
        ])
        .manage(started)
        .manage(Windows::default())
        .manage(closing::Closing::default())
        .manage(Early::default())
        .on_menu_event(menu::on_event)
        .on_window_event(|window, event| {
            let (app, label) = (window.app_handle(), window.label());
            match event {
                WindowEvent::CloseRequested { api, .. } => {
                    if !windows::may_close(app, label) {
                        api.prevent_close();
                    }
                }
                WindowEvent::ThemeChanged(_) => windows::redress(app),
                WindowEvent::Destroyed => windows::closed(app, label),
                WindowEvent::Focused(true) => {
                    let windows = app.state::<Windows>();
                    *windows.front.lock().unwrap() = label.to_string();
                    if let Some(watch) = windows.lock().get(label).and_then(|o| o.watch.as_ref()) {
                        watch.look();
                    }
                }
                WindowEvent::DragDrop(e) if label == START => {
                    let over = matches!(e, DragDropEvent::Enter { .. } | DragDropEvent::Over { .. });
                    let _ = app.emit_to(START, "drag", over);
                    if let DragDropEvent::Drop { paths, .. } = e {
                        let (app, paths) = (app.clone(), paths.clone());
                        tauri::async_runtime::spawn_blocking(move || windows::open_paths(&app, &paths));
                    }
                }
                _ => {}
            }
        })
        .setup(move |app| {
            app.manage(prefs::Prefs::new(app.path().app_config_dir()?));
            let app = app.handle();
            windows::apply_settings(app);
            let mut paths = windows::paths_of(args, &called_in());
            paths.extend(app.state::<Early>().start());
            if !paths.is_empty() {
                windows::open_paths(app, &paths);
            } else if !windows::restore(app) {
                windows::show_start(app)?;
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the app starts");
    app.run(|app, event| match event {
        // On macOS files come as an event, not on the command line, and the app stays without windows
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            if let Some(paths) = app.state::<Early>().arrive(urls.iter().filter_map(|u| u.to_file_path().ok()).collect()) {
                windows::open_paths(app, &paths);
            }
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { has_visible_windows: false, .. } => {
            let _ = windows::show_start(app);
        }
        #[cfg(target_os = "macos")]
        RunEvent::ExitRequested { api, code: None, .. } if !app.state::<Windows>().quitting.load(Ordering::SeqCst) => api.prevent_exit(),
        RunEvent::Exit => {
            // Closed one by one, nothing comes back; after "Quit" the list of windows stays as it was
            if !app.state::<Windows>().quitting.load(Ordering::SeqCst) {
                windows::save_session(app);
            }
            busy::clean_up();
        }
        _ => {}
    });
}

/// A second start without a file: the window that was in front, otherwise the start window.
fn front(app: &tauri::AppHandle) {
    let label = app.state::<Windows>().front.lock().unwrap().clone();
    match app.get_webview_window(&label) {
        Some(w) => windows::focus(&w),
        None => {
            let _ = windows::show_start(app);
        }
    }
}

fn answer_of(argument: Option<&str>) -> Option<String> {
    match argument {
        Some("--version" | "-V") => Some(format!("dyadox-desktop {}", env!("CARGO_PKG_VERSION"))),
        Some("--help" | "-h") => Some("Usage: dyadox-desktop [file.md | folder] …\n\nOpens Markdown files and folders. Without one: the start window.".into()),
        _ => None,
    }
}
