# Changelog

When a new version number reaches `main`, the pipeline publishes a release with the text of its section here.

## Unreleased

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
