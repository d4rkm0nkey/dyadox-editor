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

The container is Ubuntu 22.04, so the packages run from Ubuntu 22.04 and Debian 12 on. `BASE=ubuntu:26.04 desktop/docker/run.sh …` builds one with a newer WebKitGTK to test a finished binary there (`DYADOX_DESKTOP_BINARY=…`). `run.sh` also gives the tests a disk of 1 MB to fill up; elsewhere those tests are skipped.

Install the package with `sudo apt install ./Dyadox_*_amd64.deb`, or make the AppImage executable and start it. Then:

```sh
dyadox-desktop                       # start window, or the windows open at the end of the last time
dyadox-desktop notes.md docs/        # a file and a folder, each in its own window
```

A second start hands its files to the running app; relative paths count from the folder it was called in, also with the AppImage. `DYADOX_TIMING=1` prints how long a window took until it could be used.

## Structure

| Where | What |
| --- | --- |
| `main.ts`, `start/` | Every window loads the same page; Rust says whether it is the start window or a document. |
| `document.ts` | Mounts the editor (`src/lib.ts`) and connects it with menu, closing, file manager. Closing and changing to the folder run one after the other. |
| `backend.ts` | `Backend` of the editor: line endings, BOM and encoding through `local/textFormat.ts`, neighbours of a single file. |
| `webview.ts` | What a browser does by itself: links to the web, downloads, media in WebKitGTK. |
| `i18n/messages.ts` | All texts, English and German. `npm run desktop:messages` copies those of the native menu to `src-tauri/messages.json`. |
| `src-tauri/src/workspace.rs` | What a window may touch: one canonical folder, or one file in it. |
| `src-tauri/src/write.rs`, `apply.rs` | Replacing a file as a whole, in place where that is impossible; several changes in one step with rollback; trash. |
| `src-tauri/src/busy.rs` | Who writes where, and which files are half written. |
| `src-tauri/src/watch.rs` | Changes from outside. |
| `src-tauri/src/protocol.rs` | `dyadox-file:`, the address of images and media. |
| `src-tauri/src/webview.rs` | What a web view must not do by itself: leave the app, offer "Reload". |
| `src-tauri/src/windows.rs`, `closing.rs`, `menu.rs`, `prefs.rs` | Windows and session, who may close when, native menu, settings. |
| `src-tauri/tests/`, `tests/`, `../tests/desktop.test.ts` | Rust with real files, the whole app in WebKitGTK (`unsaved.test.ts`: text that is only in the window; `loss.test.ts`: what else must never be lost or read by others; `windows.test.ts`: several windows, folders and starts), the TypeScript side with a stand-in for Rust. |

### Writing

Normally a file is replaced as a whole: the new text is written next to it, flushed to the disk and renamed over the old file. Whoever reads meanwhile, and a power cut, finds the old or the new text. Permissions, extended attributes and symbolic links stay. Before that its SHA-256 is compared with the version the editor knows. If it differs, nothing is written and the editor asks. Between comparing and renaming there are a few microseconds in which another program could still write; no system offers a rename on condition.

Three kinds of files cannot be replaced without tearing something apart and are changed in place: a file with several names (hard links), one that belongs to somebody else, and one in a folder that takes no new files. This is not all or nothing. The file is compared again right before, and on Linux the space for a longer text is reserved first, but whoever reads in that moment, or a power cut, can catch half of it. If writing fails halfway, the app puts the old text back as far as it can.

Every other problem is an error that leaves the file as it was, above all a full disk; the text stays in the editor. On Windows a file that another program has open is tried again for about a second. If Windows fails between moving the old file away and the new one in, the app puts the old one back; if even that is refused, the message names the hidden file next to it that has the text.

Each write holds only the paths it touches, all of them taken in one step (`busy.rs`), and works on a thread of its own. So a drive that hangs stops what lies on it, not the other windows, and two renames never wait for each other forever.

What the person has given up is not written: that is asked right before the new file takes the place of the old one, and the temporary file goes. If the app ends in the middle, it removes its temporary files on the way out. After a crash or a power cut one may stay (`.dyadox-` and six characters, `.tmp`); opening its folder, or a file in it, removes it once it is older than a day and belongs to the same person.

Several changes in one step, such as a rename with its links, are taken back one by one if one fails. That is not atomic either: after a crash in the middle some may be done and others not.

A file with CRLF or a BOM keeps both. Files with mixed line endings, UTF-16, another encoding or write protection open for reading only, with the reason above the page. If a rename would have to change links in such a page, the app names it and asks whether to go on without them. Until the answer nothing is renamed. Pages that could not be read at all are named after the rename: links in them may lead nowhere, and nobody can tell which.

### Reading

Only a file that does not exist counts as empty. One that is larger than 5 MB, that the person may not read or whose drive does not answer stays closed, with the reason and "Try again", and is never written. The limit is measured in WebKitGTK: with 1 MB of text a key takes 0.2 seconds, with 5 MB more than one, with 10 MB the window stops responding. A file that is open and grows over the limit is saved, and the app says once that it could not be opened again. While it is open it stays readable up to 20 MB, so that changes from outside can still be compared.

### Watching

The notifications of the system are only a hint to look: the app compares the disk with what the interface knows. So a file saved by renaming (vim, VS Code) is one change, own writes are none, and lost notifications cost time but no change. On Linux each shown folder has a watch of its own, which leaves out `.git` and `node_modules`. If the system refuses a watch (network drives, `fs.inotify.max_user_watches`), the app looks every 3 seconds, and always when a window gets the focus.

### A single file and its folder

A window with one file may read this file and the images, media, `.viz` files and `layout.json` its page shows inside the same folder. It writes only the file. "Open the folder of this file" switches the same window to the folder without asking again: Rust knows the folder already, the click is the consent, and pages cannot run scripts that could click. A new selection in a dialog would only be a detour to the same folder. If another window shows the folder already, that one comes to the front with the page and this one closes. A hidden file (`.notes.md`) does not have the command, because its folder would not show it.

### Closing and reloading

A window asks its interface before it closes. That answers at once, lets the editor save (`save()`), and asks the person if files are left that are not saved or if it takes longer than 8 seconds. What is saved only the editor knows; the app keeps no list of its own. "Close without saving" drops the text for good, nothing of it is written afterwards, also not by a save that was under way. If everything is saved after all while the question is open, the question goes and the window closes. Only an interface that gives no sign of life for 8 seconds gets a native question instead. Every window and every attempt has its own state (`closing.rs`), also with "Quit". The same goes for "Open the folder of this file".

A web view can also reload its page. The keys for it are off, the native menu keeps only what copies, pastes, spells and plays, and if text is unsaved (from the first keystroke on), a reload by any other way (another language) asks first. On macOS the web view does not show that question.

### Security

- The page never names a full path. It sends paths relative to what the person has opened; `..`, absolute paths, hidden folders and symbolic links that lead outside are refused in Rust.
- `capabilities/` allows only the commands of this app, for start window and documents separately, and no plugin command.
- The CSP allows scripts only from the app. Scripts in pages never run (`scripts: 'never'`). Files come through `dyadox-file:` with `Content-Security-Policy: sandbox` and `nosniff`, so an SVG opened alone runs no script either.
- Only the app reads files. `dyadox-file:` refuses every other origin, also `null`, which any foreign page in a web panel can give itself with a sandboxed frame. Images and videos name no origin; for them the address has a key that is new with every start and that only the app knows.
- The window never leaves the app. The interface catches links, also those inside an SVG, and Rust stops every other address (`webview.rs`): on Linux before the page is replaced, on Windows through the navigation event of the window, on macOS with a navigation delegate in front of the one from Tauri.
- Links open in the browser of the system, only `http`, `https` and `mailto`. Files that could be programs are shown in the file manager, not opened.
- Opening a file tells nobody. Web panels, images and videos from other servers load only after a click, server by server and until the window is closed; `theme.css` and styles in pages are cleaned of such addresses (`external: 'ask'`).

### Settings

In the configuration folder of the app (Linux `~/.config/dev.dyadox.desktop`, macOS `~/Library/Application Support/dev.dyadox.desktop`, Windows `%APPDATA%\dev.dyadox.desktop`): `settings.json`, `keybindings.json`, `state.json`, `projects/`, and `app.json` with recently used files and open windows. "Help → Open Settings Folder" leads there.

## Limits

- No AI assistant, no author from Git, no check of code embedded from outside the folder: these need the local server.
- Folders with more than 10,000 entries are shown in part, with a notice.
- `.git`, `node_modules`, hidden folders and folders with a `CACHEDIR.TAG` are left out. `AGENTS.md` and `CLAUDE.md` are shown, unlike with `dyadox serve`, because any folder can be opened here.
- Text files over 5 MB do not open. One that is open already may grow.
- Files whose name is not UTF-8 are not listed and do not open, with a message; a folder with such a name opens, but does not come back at the next start and is not among the recently used.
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

## Releases

The pipeline (`.github/workflows/ci.yml`) publishes a release when a new version number reaches `main`:

1. `node scripts/release.mjs bump 0.2.0` in `app/` writes the number into all files. Describe the version in `CHANGELOG.md` under `## 0.2.0`; without that section the tests fail.
2. In the pull request the pipeline already builds and tests the `.deb`; it lies in the run as the artifact `desktop-linux`.
3. After the merge, once everything is green, it sets the tag `v0.2.0` and publishes the release with the text from the changelog, the `.deb` and the npm package. `npm publish` stays a step by hand, with the `.tgz` from the release.

The `.deb` carries the license texts of everything built into it in `/usr/share/doc/dyadox/`. The AppImage is not part of a release: it would bring WebKitGTK and further libraries along, with their license duties and without updates.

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
- [ ] In a page with a web panel nothing of it loads before the click on "Load".
- [ ] Pull out the drive of an open file while typing: the text stays, "Not saved" is shown, and it is saved once the drive is back.
- [ ] Delete a page: it lies in the trash and can be put back.
- [ ] Show in file manager selects the file. A link opens in the browser.
- [ ] Print, export a diagram as PNG, copy and paste text and an image.
- [ ] Light, dark and switching the system while the app is open: title bar, menu and page fit together.
- [ ] Quit with several windows, start again: they come back at their places. Repeat with a second screen that is unplugged.
- [ ] Type with an input method or dead keys; screen reader reads the page and the start window.

Linux also: GNOME and KDE, Wayland and X11, the `.deb` and the AppImage, scaling at 125 %. Wayland does not let apps place their windows, so only the size comes back there.

Windows also: paths with umlauts, on a network drive and over 260 characters; a file open in Word; `Ctrl+N/O/W`; per user and for all users; SmartScreen text; save while a virus scanner or a sync client has the file open; `F5` and the native menu, also in a web panel.

macOS also: Intel and Apple silicon; opening files from the Finder while the app does not run yet; `⌘Q` with unsaved changes; the app stays in the Dock without windows; a link in an SVG and the native menu do not lead the window away, a web panel and links still work; permission for Documents and Desktop.
