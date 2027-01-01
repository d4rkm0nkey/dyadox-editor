# Security

## Reporting a vulnerability

Please do not open a public issue. [Report it privately on GitHub](https://github.com/d4rkm0nkey/dyadox-editor/security/advisories/new) instead, in English or German. Only the maintainer sees the report.

What helps most: the version (`dyadox --version`), your system, and the steps or a small docs folder that shows the problem.

One person maintains Dyadox, so an answer can take a few days. Once a fix is released, the report is published as an advisory, with your name if you like.

## Which versions get fixes

Only the latest release. The Claude Code plugin comes straight from `main`, so there it is the latest state.

## What Dyadox promises

These are the borders that matter most. If you find a way across one of them, that is a vulnerability:

- **Docs from others run no code in the app.** JavaScript in docs runs there only after you have allowed it for this folder. Until then HTML is shown without scripts.
- **The local server is only for you.** It listens on `127.0.0.1` and gives out files only to a window that the command `dyadox` has opened, not to other websites in your browser.
- **In your repo, the app writes only inside the docs folder.** Code from the repo can be shown on a page (`<code-file>`), but only up to the Git root and only for reading.
- **`dyadox mcp --read-only` does not change the docs.**
- **The key for your AI service stays on your computer.** It is in `~/.config/dyadox/ai.json`, readable only by you, and goes only to the address you entered with it.

## What you should know

- Once you allow scripts in a folder, they can read and change the files in it. Allow them only for docs you trust.
- `dyadox render`, `dyadox diff` and `dyadox build` draw the pages in a browser of their own, without a window, and **run the scripts in the docs without asking**. The server behind it can only read. For docs from someone you do not trust, use the app or `dyadox check`, which runs nothing.
