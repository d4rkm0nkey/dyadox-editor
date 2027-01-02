# Security

## Reporting a vulnerability

Please do not open a public issue. [Report it privately on GitHub](https://github.com/d4rkm0nkey/dyadox-editor/security/advisories/new) instead, in English or German. Only the maintainer sees the report.

What helps most: the version (`dyadox --version`), your system, and the steps or a small docs folder that shows the problem.

One person maintains Dyadox, so an answer can take a few days. Once a fix is released, the report is published as an advisory, with your name if you like.

## Which versions get fixes

Only the latest release. The Claude Code plugin comes straight from `main`, so there it is the latest state.

## What Dyadox promises

These are the borders that matter most. If you find a way across one of them, that is a vulnerability:

- **Docs from others run no code.** JavaScript in docs runs only after you have allowed it for this folder, in the app as well as with `dyadox render`, `diff` and `build`. Until then HTML is shown without scripts. This also covers HTML and SVG files in the folder and pages shown in a `<web-panel>`: they never get the access of the app.
- **The local server is only for you.** It listens on `127.0.0.1` and gives out files only to a window that the command `dyadox` has opened, not to other websites in your browser.
- **In your repo, the app writes only inside the docs folder.** Code from the repo can be shown on a page (`<code-file>`), but only up to the Git root and only for reading. Symbolic links do not change that, and the files in `.git` are off limits.
- **`dyadox mcp --read-only` does not change the docs.**
- **The key for your AI service stays on your computer.** It is in `~/.config/dyadox/ai.json`, readable only by you, and goes only to the server you entered it for, also if the address in the settings changes later.

## What you should know

- Once you allow scripts in a folder, they can read and change the files in it. Allow them only for docs you trust.
- `dyadox render`, `diff` and `build` also run scripts with the option `--allow-scripts`. Such a script cannot change files, but it can read every text file up to the Git root and send it anywhere. Leave the option out in a pipeline that runs for pull requests from strangers.
