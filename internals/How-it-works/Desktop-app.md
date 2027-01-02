---
title: How the desktop app saves without a server
covers:
  - app/desktop/src-tauri/src/write.rs
  - app/desktop/src-tauri/src/watch.rs
  - app/desktop/src-tauri/src/commands.rs
  - app/desktop/backend.ts
  - app/local/textFormat.ts
---
# How the desktop app saves without a server

The desktop app is the same editor in a window of its own. In place of the daemon, a program in Rust reads, writes and watches the files. It writes a new text into a second file first and then puts it in the place of the old one, but only if the old one is still what the editor has read. So after a full disk or a power cut you have the old text or the new one, and not half of it. Only [three kinds of files](#some-files-cannot-be-replaced) are written in place.

## The same editor makes other promises here

The editor does not notice where it runs. The differences come from who provides the files:

| | `dyadox docs/` in the browser | Desktop app |
|---|---|---|
| Files go through | the daemon, by HTTP | functions in Rust that the page calls |
| A change by another program is found | by reading the file before each save | by a version, the SHA-256 of the bytes, which Rust compares |
| A save | writes into the file | puts a finished file in its place |
| A rename with its links | file by file | one step, taken back if a part fails |
| Windows line endings | become Unix ones | stay |
| Deleted files | are gone | go to the trash |
| Scripts in the docs | run after you allow it | never run |
| Pictures and panels from other servers | load at once | load after a click |
| AI assistant | yes | no, it needs the daemon |

## The file is compared twice

The left side is the normal way. The same question comes twice, because the work between takes time:

<flow direction="tb">
  Editor [start]: text and the version it is based on
  first = Still this version? [decision]
  second = Still this version? [decision]
  Write a second file: same folder, same permissions
  Flush it to the disk
  Rename it over the old file [end]: new version goes to the editor
  Ask the person [error]: nothing was written
  Editor -> $first
  $first -> Write a second file: yes
  Write a second file -> Flush it to the disk
  Flush it to the disk -> $second
  $second -> Rename it over the old file: yes
  $first -> Ask the person: no
  $second -> Ask the person: no
</flow>

The second file lies in the same folder, because a rename replaces a file only within one file system. Its name begins with a dot, so neither the page tree nor the watcher sees it. Between the second question and the rename a few microseconds remain. No system offers “rename only if nothing has changed”, so this gap cannot be closed.

| What goes wrong | The file afterwards | Your text |
|---|---|---|
| The disk is full | untouched, because the second file was the one that did not fit | stays in the window, “Not saved” |
| The power fails before the rename | the old text, complete. On Windows there is a short moment in which it is only in a second file, `….tmp.old` | gone from the window. If the second file was already complete, the text is in it for at least a day |
| Another program has saved | their text | stays in the window, and you are asked |
| On Windows, a virus scanner has the file open | the new text if the file is free again within a second (up to six more tries), otherwise the old one | saved, or “Not saved” |

After a power cut the second file can be left over, for example `.dyadox-a8Kq2Z.tmp`. The app removes it when this folder is opened again and the file is more than a day old.

## Some files cannot be replaced

A rename gives the name to a new file. For three kinds of files this would break something: a file with several names (hard links), a file whose owner or group you cannot pass on to the new one, and a file in a folder where you may not create new ones. They are written in place. If the new text is longer, on Linux the space is reserved before the first byte changes, and if writing fails halfway, the old text is written back as far as possible. Only for these files can a power cut leave half a text.

## A file comes back in the form it had

The editor knows only lines that end in `\n`. So [textFormat.ts](../../app/local/textFormat.ts) removes the byte order mark and the line endings when it reads a file, and restores them when it writes. In these runs, *old* was replaced by *new* where that is allowed:

| Bytes in the file | In the editor | Written back |
|---|---|---|
| `# A\r\nold\r\n` | `# A\nold\n` | `# A\r\nnew\r\n` |
| byte order mark, then `# A\nold\n` | `# A\nold\n` | byte order mark, then `# A\nnew\n` |
| `# A\r\nold\n` | `# A\nold\n` | read only: which line had which ending is lost |
| “Grüße” in Windows-1252 | `Gr��e` | read only: two letters could not be read |
| UTF-16 | the text | read only |

What cannot be written back exactly is not written at all. A notice above the page says why.

**Size.** A text file over 5 MB is not opened. This was measured: with 1 MB of text a key takes 0.2 seconds, with 5 MB more than one, with 10 MB the window stops. A file that grows while it is open can still be read up to 20 MB, otherwise nobody could compare it any more.

## A notification only says where to look

Programs save in different ways. Vim moves the old file away and creates a new one, others write a second file and rename it. If the app passed on what the system reports, one save would be a deletion and a creation, and the editor would say that the page was deleted.

So the app keeps a picture of what the editor knows, with a hash for each text that was read or written. After a notification it waits for 40 ms of silence, and a little longer if a known file is missing or empty at the moment. Then it compares the disk with this picture and reports the difference. A save by Vim is one change. The editor’s own save is none, because its hash is already in the picture. If the system cannot watch a folder, for example on some network drives, the app compares every three seconds.

## A window reaches only what you opened

Each window with docs belongs to one file or one folder. The page of a folder sends only relative paths, and [workspace.rs](../../app/desktop/src-tauri/src/workspace.rs) turns them into real ones. Everything that leads outside is refused: `..`, an absolute path, a symbolic link to somewhere else, and folders such as `.git` and `node_modules`.

How to let the page call a new function in Rust is in [Guides](../Guides.md#call-something-in-the-system-from-the-desktop-app).

## Limits

- **Several changes in one step are not safe against a power cut.** If one of them fails, [apply.rs](../../app/desktop/src-tauri/src/apply.rs) takes the others back. But there is no log of what was planned, so after a crash in the middle some are done and others are not.
- **Folders with more than 10,000 entries** are shown in part, with a message.
- **Windows and macOS** are built, but [according to the README](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/app/desktop/README.md#windows-and-macos) nobody has started the app there yet.

## In the code

| What | Where |
|---|---|
| Writing one file | `write_held`, `prepare`, `overwrite` in [write.rs](../../app/desktop/src-tauri/src/write.rs) |
| Several changes, taken back on an error | `apply`, `take_back` in [apply.rs](../../app/desktop/src-tauri/src/apply.rs) |
| Changes from outside | [watch.rs](../../app/desktop/src-tauri/src/watch.rs) |
| What the editor sees of it | `desktopBackend` in [backend.ts](../../app/desktop/backend.ts) |
| Tests | `cargo test` in `app/desktop/src-tauri/` with real files, `npm run test:desktop` for the app in its window |

What must always hold when you change this code:

- A path from the page is never used as it is, always through `workspace.rs`.
- An error while the second file is prepared leaves the old one alone. Only the three cases above are written in place.
- What the editor calls a version is the hash of the bytes in the file, not of the text in the window. Otherwise every file with Windows line endings would be a conflict.

How to build it, how closing works and what protects it from foreign pages is in [its README](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/app/desktop/README.md).

<!-- verify: ignore .dyadox-a8Kq2Z.tmp, allow-save-keys, ….tmp.old -->
