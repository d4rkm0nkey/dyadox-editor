---
title: You type dyadox docs/
covers:
  - app/server/cli.ts
  - app/server/daemon.ts
  - app/src/main.ts
---
# You type `dyadox docs/`

The command itself prints one line. It makes sure that one background process runs, the daemon, gets a ticket from it, opens a window and exits. The window loads all pages and diagram files of the docs before it shows the first page, because links, search and the page tree need all of them. In a measured first start with a small project, the daemon was ready and the window had its address after 0.65 seconds. Loading the page is not included in this time.

## From the command to the first page

There are three programs in this picture. The command line ends at once, and the daemon stays until the last window is closed. The secret is in no address: the window gets a ticket that works once, and exchanges it for a cookie.

<sequence numbered="yes">
  You [person]
  Command line
  Daemon
  Editor
  You -> Command line: dyadox docs/
  Command line -> Daemon: ping, is somebody there?
  note Command line: nobody answers, so it starts the daemon and asks again
  Command line -> Daemon: open this folder, with the secret
  Daemon --> Command line: address with a ticket
  Command line -> Editor: opens a window with this address
  Editor -> Daemon: page with the ticket
  Daemon --> Editor: cookie, continue without the ticket
  Editor -> Daemon: list of files, all pages, diagram types
  Daemon --> Editor: the docs
  Editor -> Daemon: tell me about changes
  Editor --> You: start page
</sequence>

## What each part does

**The command line finds the folder.** Without an argument it takes `docs/` in the root of the Git repo, otherwise the current folder. It finds the root by looking for `.git`, so Git does not have to be installed.

**The port is the lock.** The command line asks `http://127.0.0.1:5180/_dyadox/ping`. There are three answers: nobody is there, Dyadox is there, or another program has the port. In the first case it starts itself again in the background with `--daemon` and asks every 100 ms until the daemon answers. After five seconds it gives up and names the log file. If you start two commands at the same moment, both start a daemon, but only one gets the port. The other one ends, and both commands find the first.

**One daemon serves all projects.** So there is one port, one login and one process to stop, and the address of a project stays the same. Each has its own address, `/p/<name>-<hash>/`. The hash is made from the path of the folder, so the same docs always have the same address, and a bookmark works again as soon as a daemon is running.

**The window is a browser without an address bar**, if a Chromium browser is installed, otherwise a tab in your usual browser.

**The editor starts in two steps.** [main.ts](../../app/src/main.ts) loads the settings, the language and the trust first and only then the app, because many modules read their settings when they are loaded. Then [App.vue](../../app/src/ui/App.vue) loads the file list, all pages and `.viz` files, the diagram types and the theme, in this order. The search index is built in the background.

**One request stays open.** The daemon uses it to report changes to the docs on the disk. It is also how the daemon knows that a window is open.

## What happens at the end

You close the window, and the open request ends with it. When the last window has been closed for 60 seconds, the daemon stops by itself. `dyadox stop` does it at once.

## When something is different

- **The docs are open already.** No second window opens, the command only says so. `dyadox -n` opens one.
- **The port is taken** by another program: the command says so and suggests `DYADOX_PORT=5181 dyadox`.
- **After an update** the old daemon keeps running until its last window is closed. New windows already get the new editor, because the daemon reads it from the disk, but they talk to the old server. `dyadox status` shows its version, `dyadox stop` helps. Whether this is on purpose is not recorded.
- **Six windows in one browser**: none of them can save any more, until you close one (take one in which you have typed nothing). Each window holds one request open, and a browser allows six to the same server. With a seventh window you notice it, because it stays empty. With six, the header says “Saving …” and does not stop. Do not look for this with `npm run dev`: there the changes come through a WebSocket, which does not count.

## Read on

- Why all this effort for a server on your own computer: [Login](../How-it-works/Login.md)
- What happens when you type the first word: [How a keystroke reaches the disk](../How-it-works/Saving.md)
