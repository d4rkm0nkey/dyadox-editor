---
title: Why a server on your own computer asks who you are
covers:
  - app/server/daemon.ts
  - app/src/core/trust.ts
  - app/server/requests.ts
  - app/server/aiApi.ts
  - app/server/storage/inside.ts
---
# Why a server on your own computer asks who you are

The local server of Dyadox, the daemon, can change files. “Only reachable from this computer” does not protect it, because every website you visit runs on this computer too, in your browser. So the daemon checks each request: is it addressed to me, and does it come from my own page? And for everything that reads or writes docs: does it have the cookie that you only get with a ticket from the command line? A second check is about the docs themselves: scripts in pages are blocked until you trust the folder.

## Three others can reach this server

The daemon listens on `127.0.0.1`, so nobody in the network can reach it. But look at who else is on your computer: a website in another tab can send requests to `http://127.0.0.1:5180`. Another person with an account on the same machine can open the same address. And a page from a repo you have just cloned is displayed by Dyadox itself.

## A random port or a secret address is not enough

A random port does not help, because a website can try all ports. A secret in the address does not help either, because an address is not secret: it is in the history of the browser, in bookmarks and in screenshots.

## From the secret to the cookie

The daemon has one secret, 32 random bytes in a file that only you can read. The command line can read this file, but a web page cannot. So the command line exchanges it for a **ticket**: valid once, for 60 seconds, for one project. Only the ticket goes into the address. The browser exchanges it for a **cookie** at once and continues without it in the address. A ticket that somebody finds later is worthless. The cookie is valid for a year, so a window you left open still works tomorrow. It is `HttpOnly`, so no script in a page can read it. The whole way from the command to the page is in the walkthrough [You type `dyadox docs/`](../Walkthroughs/Start.md).

Only the ticket is ever in an address:

| | Where it is | How long it is valid | What it does |
|---|---|---|---|
| **Secret** | in a file | until you delete the file and the daemon has ended | starts the daemon and asks it for tickets |
| **Ticket** | in the address of the new window | once, within 60 seconds | turns a new window into one that is logged in |
| **Cookie** | in the browser | a year | comes with every request of the window |

These are answers of a running daemon. Each refusal stands for one danger:

| Request | Danger | Answer |
|---|---|---|
| With the cookie, from Dyadox itself | none | 200 |
| For data, without the cookie | another person on the computer | 401 “Not logged in” |
| `Host: evil.example` | a website whose name suddenly leads to 127.0.0.1 | 403 “Unknown host” |
| `Origin: https://evil.example` | a website sends a request | 403 “Foreign origin” |
| The same ticket a second time | an address from the history | 401 |
| `GET …/file?path=../src/a.ts` | a path with `..` that leads out of the docs | 400 “Path outside the space” |

The third row needs an explanation. A website can let its name point to its own server first and to `127.0.0.1` a second later. For the browser, both are the same website, so the usual protection between websites does not help. This is called DNS rebinding. But the browser still sends the name of the website in `Host`, and the daemon only accepts its own names.

A request for a picture or a link has no `Origin`. Against those, the cookie is marked `SameSite=Strict`: the browser does not send it along if another website started the request.

The checks run in a fixed order in `handle` in [daemon.ts](../../app/server/daemon.ts): first host and origin, then the secret for a call of the command line, or ticket and cookie for a window. The path is checked last, by the storage.

## Docs from strangers

The docs can contain HTML and JavaScript, for everything that no diagram type covers. In your own docs this is useful. In a cloned repo it would be foreign code with your cookie.

So a folder is not trusted at first. Scripts in pages do not run, and the HTML is cleaned before it is shown (`sanitizeTree` in [trust.ts](../../app/src/core/trust.ts)): handlers such as `onclick`, `javascript:` addresses and embedded objects are removed. Reading and editing keep working. Where a `.viz` file or a component contains a script, a notice says that it is blocked and offers to allow scripts in this folder. In a trusted folder, a script also runs inside a component such as `<card>`. Directly in a Markdown page it does not run while you read or edit the page, trusted or not.

The cleaning works on parsed elements in a `<template>`, which loads and runs nothing, and never on the text, because HTML can be written in too many ways for a search. Your answer is stored in your user folder: if it were in the docs, a repo could declare itself trusted.

**Files that are opened on their own.** An HTML or SVG file in the docs has the same address as the app. If you open it from a link, it would be a page with the rights of the app. So in a folder without trust, the daemon sends such a file with the header `Content-Security-Policy: sandbox`: the browser shows it, but runs no script in it and treats it as a foreign page.

**Forms.** A form needs no script. It could send a request to the daemon, for example the one that allows scripts. The app itself never uses a form for this, so the daemon refuses every change that comes from one (`fromForm` in [requests.ts](../../app/server/requests.ts)).

**The command line.** `dyadox render`, `diff`, `build` and the render tool of `dyadox mcp` draw pages in a browser of their own. They read your answer for the folder. Without it they leave the scripts out and say so. For `render`, `diff` and `build`, the option `--allow-scripts` runs them anyway. `dyadox mcp` has no such option, so an AI agent cannot allow scripts through it.

**Links to other places.** Git can store symbolic links, so a repo can contain a page `notes.md` that is really a link to a private file on your computer. If Dyadox followed it, an AI agent could read that file, and saving the page would overwrite it. So [inside.ts](../../app/server/storage/inside.ts) looks at where a path really ends before a file is touched:

| | Allowed up to |
|---|---|
| Reading | the root of the Git repo, because pages show code from there |
| Writing, renaming, deleting | the docs folder |
| `.git` | never, because its hooks and settings can start programs |

The same rules hold for the commands and for `dyadox mcp`. Even the docs folder can be such a link. If it is in a repo and leads out of it, Dyadox does not open it and names the real folder. You can open that one by its own path, because then you have chosen it and not the repo.

## The key of your AI service stays in the daemon

If you connect an AI service, its key is in `~/.config/dyadox/ai.json`, readable only by you. When you enter the key, the editor sends it to the daemon once and never gets it back. It sends its questions to the daemon, and the daemon adds the key and passes them on ([aiApi.ts](../../app/server/aiApi.ts)). The settings window only learns whether there is a key and for which server. The daemon stores the key together with this server and sends it to no other one. If you change the address, the key stays in the file but is not used, until you go back or enter a new one. The file is in your user folder and not in the docs, because there it would end up in Git.

## Restarts, two ports and code outside the docs

**The daemon restarts while a window is open.** If the secret were new each time, every open window would be logged out. So it stays the same, and the daemon remembers which project belongs to which address.

**Two daemons on two ports.** Browsers do not separate cookies by port. Both would overwrite each other's cookie, so the port is part of its name: `dyadox_5180`.

**A page shows code from outside the docs.** `<code-file>` embeds source files, and those are not in the docs folder. For this there is a route of its own: read only, and only up to the root of the Git repo. The path is checked twice, before and after symbolic links are followed.

## Limits

- The trust question is about scripts in pages. It is one layer of protection and no proof that a folder is harmless. Treat docs from people you do not know like their code.
- One login counts for all projects of this daemon. The ticket is for one project, the cookie is not.
- Trust is for a whole folder and stays until you withdraw it. A script that comes later with `git pull` runs without a new question.
- If scripts run in these commands, because of `--allow-scripts` or because you trust the folder, they cannot change files: the server behind them only reads. But they can read every text file up to the root of the Git repo and send it anywhere. Leave the option out in a pipeline that runs for pull requests from people you do not know.
- Pictures from other servers load as soon as you open a page, also in a folder you do not trust. So their server learns that you read it. The desktop app asks first.
- The dev server for working on Dyadox (`npm run dev`) has no login.

## In the code

| What | Where |
|---|---|
| All checks in order | `handle` in [daemon.ts](../../app/server/daemon.ts) |
| Secret, tickets, projects | `ensureToken`, `openProject`, `findProject` |
| Paths | `normalizePath` in [storage.ts](../../app/server/storage/storage.ts), `pathToRead`, `pathToWrite` and `pathOfEntry` in [inside.ts](../../app/server/storage/inside.ts), for the desktop app [workspace.rs](../../app/desktop/src-tauri/src/workspace.rs) |
| The key of the AI service | `keyOf` in [aiApi.ts](../../app/server/aiApi.ts) |
| Cleaning HTML | `sanitizeTree`, `setHtml` in [trust.ts](../../app/src/core/trust.ts) |
| What the daemon refuses because of the docs | [requests.ts](../../app/server/requests.ts) |
| The answer for a folder, on the command line | `folderTrusted` in [prefs.ts](../../app/server/prefs.ts) |
| Tests | [daemon.test.ts](../../app/tests/daemon.test.ts), [trust.test.ts](../../app/tests/trust.test.ts), [docScripts.test.ts](../../app/tests/docScripts.test.ts), [docLinks.test.ts](../../app/tests/docLinks.test.ts), [aiConfig.test.ts](../../app/tests/aiConfig.test.ts) |

What must always hold when you change this code:

- A new address that reads or writes something belongs under `api/` or `files/`. The cookie is checked only there.
- Every path to the docs goes through the storage, never directly into a file function. A command that has no storage uses `pathToRead` or `pathToWrite` itself.
- HTML from the docs must go into the page through `setHtml`, never directly through `innerHTML`. Plain text must be escaped if it becomes part of HTML. This has gone wrong before: up to version 0.4.0, the `unit` of a `<bars>` chart could run code. [docsAsText.test.ts](../../app/tests/docsAsText.test.ts) checks only the places where it was forgotten, so a new one is not noticed.

The decision behind the trust: [Scripts in docs run only in a trusted folder](../Decisions/0007-scripts-in-docs-run-only-in-a-trusted-folder.md).

<!-- verify: ignore dyadox_5180 -->
