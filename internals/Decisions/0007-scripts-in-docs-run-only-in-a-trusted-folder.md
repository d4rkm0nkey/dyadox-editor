---
status: proposed
date: 2026-12-05
recovered: 2027-01-01
covers:
  - app/src/core/trust.ts
  - app/src/core/trustPrefs.ts
---
# 7. Scripts in docs run only in a trusted folder

## Context and problem

Principle 3 of Dyadox is “Open at the top”: if you want more, you can write HTML, CSS and JavaScript in the docs. But docs come from Git. If you clone a repo of somebody else and open it, you would run their code, and this code could read and change files through the local server.

## Options

**Trust per folder**, “like Workspace Trust in VS Code”. Where a script was blocked, a notice offers to allow scripts in this folder.

You may also ask about:

- **No scripts at all.** It would contradict principle 3.
- **Scripts in a sandboxed frame.** Then a script could not reach the diagram it belongs to.

## Decision

Chosen: trust per folder. Until you trust the folder, the scripts in its pages are blocked and the HTML is cleaned. Reading and editing keep working. The answer is stored in your user folder and never in the docs: “a repo cannot trust itself” ([trust.ts](../../app/src/core/trust.ts)).

## Consequences

- Good, because scripts in the pages of foreign docs do not run by default, and in your own docs the scripts in `.viz` files work once you trust the folder.
- Bad, because it is one layer of protection and can be mistaken for a proof that a folder is harmless. Docs from people you do not know still need the same care as their code.
- Bad, because trust is all or nothing. A later `git pull` can bring a new script into a folder you trusted long ago.
- Bad, because every piece of code that writes HTML from the docs into the page must go through `setHtml`. A lint rule stops `v-html` in Vue files, but nothing stops a direct `innerHTML`. Up to version 0.4.0, one place in the `<bars>` chart was forgotten.
- Since version 0.1.2 the answer also counts for `dyadox render`, `diff`, `build` and the render tool of `dyadox mcp`. Before, they ran every script. In a pipeline nobody can answer, so `render`, `diff` and `build` have the option `--allow-scripts`.

## More information

In effect since the first commit (`1f1b80d`, 2026-12-05), for the command line since `ad2be64` (2027-01-02). Since `95e67d5` a page that embeds the editor can switch scripts off for good, and since `5ac1542` it can load content of other servers only after a click (both 2026-12-24). The desktop app uses both, so scripts never run there. How it works: [Why a server on your own computer asks who you are](../How-it-works/Login.md).
