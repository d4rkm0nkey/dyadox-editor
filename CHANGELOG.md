# Changelog

When a new version number reaches `main`, the pipeline publishes a release with the text of its section here.

## 0.1.2

### Security: scripts in docs from others

Dyadox runs JavaScript in docs only after you have allowed it for the folder. Up to 0.1.1 there were ways around that, so please update (`npm install -g dyadox@latest`) if you open docs that are not your own:

- `dyadox render`, `dyadox diff` and `dyadox build` ran scripts in the docs without asking. A script could read text files in the whole Git repo and send them anywhere. Now these commands follow the permission from the app and name the pages whose scripts did not run.
- In the app, a link, a form or a web panel in the docs could start scripts without the permission, and they could change files in the docs folder. A form could also give the permission itself. Now HTML and SVG files from the docs open without scripts, and the app's server accepts changes only from the app.

The desktop app never runs scripts from docs and was not affected.

**What changes for you:** If your docs draw something with their own scripts, allow scripts for the folder once in the app. In a pipeline add `--allow-scripts` to `dyadox build`, `diff` or `render`, but only if it does not run for merge requests from strangers.

### Claude Code plugin 0.2.1

- Claude no longer allows scripts in docs on its own: it tells you when some did not run.

### Claude Code plugin 0.2.0

- The plugin is now in English: instructions, commands and the messages of the check. Claude still writes in the language of your docs.
- The commands have new names: `/dyadox:aktualisieren` is now `/dyadox:update`, `/dyadox:doku-aus-code` is `/dyadox:docs-from-code`, `/dyadox:entscheidung` is `/dyadox:decision` and `/dyadox:neue-komponente` is `/dyadox:new-component`. `/dyadox:init` stays.

The plugin comes straight from this repo, so the change does not wait for the next release. Update it with `/plugin marketplace update dyadox`.

### Documentation

- The description of the file format, [FORMAT.md](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/app/FORMAT.md), is now in English. The German one is `FORMAT.de.md`.
- The READMEs now say what was wrong or missing before: GitHub does not draw the diagrams, the editor has a panel for an AI assistant that talks to the service you enter, what is fixed, untested or not released yet, and that most of the code is written by Claude and how it is checked.

## 0.1.1

### Desktop app for Linux

Dyadox is now also available as an app that opens a single `.md` file or a whole folder, without Node.js and without a terminal. For Ubuntu 22.04, Debian 12 or later, download `Dyadox_0.1.1_amd64.deb` below and install it:

```bash
sudo apt install ./Dyadox_0.1.1_amd64.deb
```

It appears as Dyadox in your list of apps; in the terminal it is `dyadox-desktop`. You can have it next to the command `dyadox` from npm. There are no packages for Windows and macOS yet.

### Fixed

- Words in tables no longer break in the middle when a short column stands beside long text, neither in the editor nor in print and PDF.
- Tables and diagrams have the same width when editing and when reading.

## 0.1.0

The first public release: the editor, the command `dyadox` and the Claude Code plugin.
