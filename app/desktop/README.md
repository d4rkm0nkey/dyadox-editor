# Dyadox for the desktop

The Dyadox editor as a native app (Tauri 2) for Markdown files and folders on your own computer. A file opens in a window of its own, can be changed at once and is saved in the same file. Nothing is uploaded and no server runs.

## Start

```sh
cd app && npm ci
npm run dev:desktop                  # window with live reload
npm run build:desktop                # packages of this system → desktop/bundle/
npm run test:desktop                 # the built app in its real web view (Linux)
```

This needs Rust (stable) and the [prerequisites of Tauri](https://v2.tauri.app/start/prerequisites/). Without either, the build container does it all; only Docker is needed and nothing is installed on the computer:

```sh
desktop/docker/run.sh npm run build:desktop
desktop/docker/run.sh sh -c 'cd desktop && npx tauri build --no-bundle && cd .. && npm run test:desktop'
desktop/docker/run.sh sh -c 'cd desktop/src-tauri && cargo clippy --all-targets && cargo test'
```

The container is Ubuntu 22.04, so the packages run from Ubuntu 22.04 and Debian 12 on. `BASE=ubuntu:26.04 desktop/docker/run.sh …` builds one with a newer WebKitGTK to test a finished binary there (`DYADOX_DESKTOP_BINARY=…`).

Install the package with `sudo apt install ./Dyadox_0.1.0_amd64.deb`, or make the AppImage executable and start it. Then:

```sh
dyadox-desktop                       # start window, or the windows open at the end of the last time
dyadox-desktop notes.md docs/        # a file and a folder, each in its own window
```

A second start hands its files to the running app. `DYADOX_TIMING=1` prints how long a window took until it could be used.

## Structure

| Where | What |
| --- | --- |
| `main.ts`, `start/` | Every window loads the same page; Rust says whether it is the start window or a document. |
| `document.ts` | Mounts the editor (`src/lib.ts`) and connects it with menu, closing, file manager. |
| `backend.ts` | `Backend` of the editor: line endings, BOM and encoding through `local/textFormat.ts`, neighbours of a single file. |
| `webview.ts` | What a browser does by itself: links to the web, downloads, media in WebKitGTK. |
| `i18n/messages.ts` | All texts, English and German. `npm run desktop:messages` copies those of the native menu to `src-tauri/messages.json`. |
| `src-tauri/src/workspace.rs` | What a window may touch: one canonical folder, or one file in it. |
| `src-tauri/src/write.rs`, `apply.rs` | Atomic writing, several changes in one step with rollback, trash. |
| `src-tauri/src/watch.rs` | Changes from outside. |
| `src-tauri/src/protocol.rs` | `dyadox-file:`, the address of images and media. |
| `src-tauri/src/windows.rs`, `menu.rs`, `prefs.rs` | Windows and session, native menu, settings. |
| `src-tauri/tests/`, `tests/`, `../tests/desktop.test.ts` | Rust with real files, the whole app in WebKitGTK, the TypeScript side with a stand-in for Rust. |

### Writing

A file is written next to itself, flushed to the disk and renamed over the old one; permissions, extended attributes and symbolic links stay. Before that its SHA-256 is compared with the version the editor knows. If it differs, nothing is written and the editor asks. Between comparing and renaming there are a few microseconds in which another program could still write; no system offers a rename on condition. If the folder takes no new files, the file has several names (hard links) or belongs to somebody else, it is overwritten in place, because a rename would tear that apart. That is not atomic.

A file with CRLF or a BOM keeps both. Files with mixed line endings, UTF-16, another encoding or write protection open for reading only, with the reason above the page.

### Watching

The notifications of the system are only a hint to look: the app compares the disk with what the interface knows. So a file saved by renaming (vim, VS Code) is one change, own writes are none, and lost notifications cost time but no change. On Linux each shown folder has a watch of its own, which leaves out `.git` and `node_modules`. If the system refuses a watch (network drives, `fs.inotify.max_user_watches`), the app looks every 3 seconds, and always when a window gets the focus.

### A single file and its folder

A window with one file may read this file and the images, media, `.viz` files and `layout.json` its page shows inside the same folder. It writes only the file. "Open the folder of this file" switches the same window to the folder without asking again: Rust knows the folder already, the click is the consent, and pages cannot run scripts that could click. A new selection in a dialog would only be a detour to the same folder.

### Security

- The page never names a full path. It sends paths relative to what the person has opened; `..`, absolute paths, hidden folders and symbolic links that lead outside are refused in Rust.
- `capabilities/` allows only the commands of this app, for start window and documents separately, and no plugin command.
- The CSP allows scripts only from the app. Scripts in pages never run (`scripts: 'never'`). Files come through `dyadox-file:` with `Content-Security-Policy: sandbox` and `nosniff`, so an SVG opened alone runs no script either.
- Links open in the browser of the system, only `http`, `https` and `mailto`. Files that could be programs are shown in the file manager, not opened.
- As in the web app, images and videos from the web are loaded if a page contains them.

### Settings

In the configuration folder of the app (Linux `~/.config/md.dyadox.desktop`, macOS `~/Library/Application Support/md.dyadox.desktop`, Windows `%APPDATA%\md.dyadox.desktop`): `settings.json`, `keybindings.json`, `state.json`, `projects/`, and `app.json` with recently used files and open windows. "Help → Open Settings Folder" leads there.

## Limits

- No AI assistant, no author from Git, no check of code embedded from outside the folder: these need the local server.
- Folders with more than 10,000 entries are shown in part, with a notice.
- `.git`, `node_modules`, hidden folders and folders with a `CACHEDIR.TAG` are left out. `AGENTS.md` and `CLAUDE.md` are shown, unlike with `dyadox serve`, because any folder can be opened here.
- A setting changed in one window reaches other open windows when they are loaded again.
- In Vim mode the menu keeps `Ctrl+N`, `Ctrl+O` and `Ctrl+W`.
- Linux: videos over 256 MB do not play in the page. Which formats play depends on the installed GStreamer plugins.
- The AppImage carries its own WebKitGTK, which makes it large and leaves it without the security updates of the system. Prefer the `.deb`.

## Windows and macOS

`.github/workflows/desktop.yml` builds both, started by hand, unsigned. The code compiles for both, but nobody has started it there yet: go through the list below first.

| | Needed for signing | Without it |
| --- | --- | --- |
| Windows | Code signing certificate (OV or EV, key in a hardware token or a cloud HSM such as Azure Trusted Signing), `bundle.windows.signCommand` | SmartScreen warns at the first start |
| macOS | Apple Developer Program, certificate "Developer ID Application", notarization with an App Store Connect key (`APPLE_CERTIFICATE`, `APPLE_SIGNING_IDENTITY`, `APPLE_API_KEY`, `APPLE_API_ISSUER`) | Gatekeeper blocks; only "Open Anyway" in the system settings helps |
| Linux | nothing for a direct download; a GPG key for an own apt repository | – |

The keys belong in the secrets of the repository, never in a file.

## Updates

There is no updater yet; new versions are installed by hand. To add it:

1. `npx tauri signer generate` creates a key pair. The private key goes into the secrets (`TAURI_SIGNING_PRIVATE_KEY`), the public one into `plugins.updater.pubkey`. Whoever loses the private key can never update the installed apps again.
2. Add `tauri-plugin-updater`, set `bundle.createUpdaterArtifacts` to `true` and `plugins.updater.endpoints` to an https address with `latest.json`.
3. Check only when the person asks or agrees, because it tells the server that the app is used. `check()` and `download_and_install()` belong in Rust, so that the page needs no further permission.

On Linux only the AppImage can update itself; a `.deb` belongs to apt.

## Checklist by hand

On every system, with the installed package:

- [ ] Double-click on a `.md` file opens it; a second one opens another window of the same app; the same one again only comes to the front.
- [ ] Open file, open folder, new file from the start window, the menu and by shortcut; drag a file and a folder onto the start window.
- [ ] Type, close at once with the button of the title bar, open again: the text is there.
- [ ] Change the open file in another editor: it appears within a second. Change it in both at once: the notice comes and nothing is overwritten.
- [ ] Delete a page: it lies in the trash and can be put back.
- [ ] Show in file manager selects the file. A link opens in the browser.
- [ ] Print, export a diagram as PNG, copy and paste text and an image.
- [ ] Light, dark and switching the system while the app is open: title bar, menu and page fit together.
- [ ] Quit with several windows, start again: they come back at their places. Repeat with a second screen that is unplugged.
- [ ] Type with an input method or dead keys; screen reader reads the page and the start window.

Linux also: GNOME and KDE, Wayland and X11, the `.deb` and the AppImage, scaling at 125 %. Wayland does not let apps place their windows, so only the size comes back there.

Windows also: paths with umlauts, on a network drive and over 260 characters; a file open in Word; `Ctrl+N/O/W`; per user and for all users; SmartScreen text.

macOS also: Intel and Apple silicon; opening files from the Finder while the app does not run yet; `⌘Q` with unsaved changes; the app stays in the Dock without windows; permission for Documents and Desktop.
