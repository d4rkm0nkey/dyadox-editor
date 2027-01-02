# Changelog

When a new version number reaches `main`, the pipeline publishes a release with the text of its section here.

## Unreleased

### Claude Code plugin 0.3.0

- New skill `/dyadox:technical-docs`: writes technical docs for a whole codebase, from the ideas behind it to deep dives, decisions recovered from the history and guides for changes. The diagrams are Dyadox types, or Mermaid on pages that people also read on GitHub or GitLab. It brings two scripts: one surveys the repo, the other finds names, files and options in the docs that do not exist in the code.

## 0.4.1

### Security: docs from others

Please update (`npm install -g dyadox@latest`) if you open docs that are not your own. All versions up to 0.4.0 are affected:

- The `unit` of a `<bars>` chart could run code as soon as the page was open, also in docs for which you had not allowed scripts. It is now shown as text. The same is true for the ID of an element in the board editor. The desktop app blocks such code and was not affected.
- Symbolic links in a docs folder could lead out of it, so that Dyadox read or changed files elsewhere. Now it reads through a link only up to the Git root and writes only inside the docs folder. `.git` is off limits. This applies to the app in the browser and to all commands, also to `dyadox mcp`.
- The API key for the assistant also went to a new server when you changed the address. Now only the server you entered it for gets it. The key stays stored and is used again when you go back to that server.

**What changes for you:** If a repo contains the docs folder itself as a link that leads out of the repo, Dyadox no longer opens it. The message names the real folder, and you can open that one with its own path.

## 0.4.0

### Mistakes are marked while you write

The editor now reads along and marks what `dyadox check` would report: a typo in a diagram, an unknown component, a wrong attribute or value, a header that is no valid YAML, a Mermaid block that Mermaid cannot read. It does so in the page editor, in the source of every diagram and in the HTML editor.

- A wavy line stands under the exact place, red for errors and yellow for warnings, and the line number takes the same color.
- Point at the place to read what is wrong. If it is clear what was meant, a button puts it in: **Replace with ->**.
- A bar at the bottom shows the mistake at the cursor or the next one, and how many there are. `F8` and `Shift+F8` go from one to the next, `Ctrl+.` puts the one at the cursor right.
- Nothing turns red in the middle of a word: new marks wait until you pause or leave the line. The **Read** view has none.

### Converting from Mermaid

- `dyadox convert` keeps what the named shapes of Mermaid mean: database, document, person, start, stop and decision become kinds of `<flow>`. Until now they became plain boxes.
- For this, `<flow>` has the new kinds `db`, `document` and `person`. Run `dyadox types update flow` to get them in your docs.
- In German docs, decisions were lost when converting, in both directions. They now become `[frage]`.

### `dyadox check`

- It warns about a typo in the kind of an element, such as `[desicion]`. Until now that silently counted as a free tag.
- It finds errors in the variants of a diagram, and arrows from other notations in a `<sequence>`, such as `->>`. Your pipeline may therefore report something new.
- Drawings count the lines in their messages from the first line of the content, as the source below the diagram does.

### Fixed

- After a key such as `F6` or `Tab`, a click on something at the bottom edge could miss, because the key hints disappeared and moved it.

## 0.3.0

### Mermaid

Dyadox now draws ` ```mermaid ` blocks, all diagram types of Mermaid 13, in the colors of your theme, in light and dark. GitHub and GitLab draw the same blocks, so a page with Mermaid can be read there and in Dyadox. Dyadox's own diagram types stay as they are, both can stand on the same page.

- The app, `dyadox build`, `dyadox render` and the embedded editor draw Mermaid with Mermaid itself. Until now they only showed a few types, and the app showed just the code.
- You find 15 Mermaid types in the dialog for new diagrams and after `/`. You change them as text with a live preview; if a line is wrong, the message names it and the last drawing stays.
- The button **Convert to …** makes a Dyadox diagram out of a block, where there is a matching type. `dyadox convert` still does the same for whole folders.
- Blocks that set a theme of their own keep their colors. Scripts and callbacks in Mermaid blocks never run.
- `dyadox check` no longer advises against Mermaid. Instead it warns, with line and column, if Mermaid cannot read a block.
- `dyadox diff` shows changed Mermaid blocks before and after.
- `AGENTS.md` tells AI agents when to use Mermaid: on pages that people also read on GitHub or GitLab. Run `dyadox docs` once to get the new text.

The library is loaded only for pages that contain Mermaid. The npm package gets larger because of it.

### Claude Code plugin 0.2.3

- Claude writes Mermaid on pages that people also read on GitHub or GitLab, and leaves existing Mermaid blocks as they are.

## 0.2.0

### Gantt chart

`<gantt>` draws tasks as bars over days and weeks, one row per task, with milestones and dependencies. The syntax is that of the timeline:

```
<gantt year="2027">
  Design [done]: 1 Mar – 5 Mar
  Build [in-progress]: 8 Mar – 19 Mar
  ◆ Release: 22 Mar
  Design -> Build -> Release
</gantt>
```

The axis shows days as long as they fit, with shaded weekends, otherwise weeks, months or quarters. In the editor you drag tasks and their ends with the mouse, everything snaps to days.

`<timeline>` can now also be divided into days and weeks (`scale="day"`, `scale="week"`). Timelines without `scale` look the same as before.

### Git graph

`<git-graph>` shows branches, commits, merges and cherry-picks in chronological order, to explain a branching strategy, a release or a hotfix:

```
<git-graph>
  main: First version [v1.0]
  main -> develop
  develop: Add search
  develop -> main: Release [v1.1]
</git-graph>
```

It runs to the right as long as it fits the page, otherwise down. You can play it step by step.

### Mermaid

- `dyadox convert --write` now also converts `gantt` and `gitGraph` blocks. The built site (`dyadox build`) and the pictures of `dyadox render` already show them as Dyadox diagrams without converting. Dates that Mermaid computes (durations, `after`, excluded days) become fixed dates, and `after` also becomes a dependency. Gantt blocks that only contain times of day stay code blocks.
- `dyadox convert` names the type of blocks that start with a configuration, instead of `---`.

### Getting the new types

New docs (`dyadox init`) have both types. Existing docs get them with `dyadox types add gantt git-graph`, or in the app in the dialog for new diagrams.

### Claude Code plugin 0.2.2

- Claude knows when to use the two new types, and only uses types your docs have.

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
