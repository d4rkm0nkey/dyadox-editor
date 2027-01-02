---
title: Reference
covers:
  - app/server/prefs.ts
  - app/package.json
---
# Reference

For looking things up: words, views, folders, files and commands.

## Words

| Word | Meaning |
|---|---|
| **Docs folder** | The folder with the pages. You name it, otherwise Dyadox takes `docs/` in the Git repo, otherwise the current folder. |
| **Page** | A Markdown file. `X.md` and the folder `X/` next to it are one entry in the tree: the page and its subpages. |
| **Component** | A tag in a page that Dyadox draws, for example `<flow>` or `<card>`. |
| **Shorthand** | The short text inside a component, for example `Cart -> Payment: order`. |
| **Diagram type** | The description of a component: its kinds of boxes, arrows and colors. A YAML file in `components/` of the docs. |
| **Kind** | What a box is, written in brackets: `Stock [store]`. In the YAML file the kinds are listed under `tags:`. “Tag” in these pages always means the tag in the page, such as `<flow>`. |
| **Shipped type** | A diagram type that comes with Dyadox. It is copied into your docs and then belongs to them. |
| **`.viz` file** | A diagram or HTML of its own, embedded in a page like an image. |
| **Mermaid block** | A code block with the language `mermaid`. GitHub and GitLab draw it too. [Mermaid](How-it-works/Mermaid.md) |
| **`layout.json`** | The positions of boxes that were placed by hand. For `X.md` it is `X/layout.json`. |
| **Variant** | A changed version of the same diagram, written as a `variant:` block. |
| **Store** | The part of the editor that holds one text per file, saves it and keeps the history for undo. |
| **Backend** | What gives files to the editor: the daemon, the desktop app or an embedding page. |
| **Daemon** | The local server. One process for all docs folders of a person, started by `dyadox docs/`. |
| **Visual mode** | Writing without seeing Markdown. The file is the same. |
| **Preview** | The picture above the text in the editor for a `.viz` file or a piece of HTML. You can edit its diagrams with the mouse. |
| **Live editing** | Several people type in the same page at the same time. Only where the editor is part of another web app that has a server for it, not with `dyadox docs/`. |
| **Docs language** | The language of the content (`lang:` in `dyadox.yaml`). It decides about dates, sorting and new pages. The language of the buttons is another setting. |
| **Trust** | Your permission that scripts in the pages of this folder may run. |
| **Drift** | Code has changed, and the page that describes it has not. |
| **`sd-`** | The prefix of tags and CSS classes in the code. It comes from *SuperDoc*, the first name of the product, and stays because docs already use it. |

## Views

The same text can be shown in many ways. Each view reads it from the store, also those without an editor, and they draw pages and diagrams with the same code, mostly through `mount` in [render.ts](../app/src/core/render.ts):

| View | When you see it | Where the code is |
|---|---|---|
| Page editor, with Markdown or in visual mode | you open a page | [MarkdownEditor.vue](../app/src/editors/MarkdownEditor.vue) |
| The same page for reading, or as plain text | the buttons *Read* and *Text* | the same file |
| Diagram editor: canvas and text | you click *Edit* on a diagram with boxes and arrows | [GraphEditor.vue](../app/src/editors/GraphEditor.vue) |
| Editors for boards and timelines | the same, for these types | [BoardEditor.vue](../app/src/editors/BoardEditor.vue), [TimelineEditor.vue](../app/src/editors/TimelineEditor.vue) |
| Properties: a field for each attribute | the same, for all other components | [PropsEditor.vue](../app/src/editors/PropsEditor.vue) |
| Mermaid: the drawing, and its text below | the same, for a Mermaid block | [MermaidEditor.vue](../app/src/editors/MermaidEditor.vue) |
| HTML, CSS and JavaScript with a preview | you open a piece of HTML or a `.viz` file. If the file holds exactly one diagram, the editor of this diagram opens at once | [HtmlEditor.vue](../app/src/editors/HtmlEditor.vue) |
| Workshop: YAML and a picture to try it | you open a diagram type | [PluginWorkshop.vue](../app/src/editors/PluginWorkshop.vue) |
| Other files: a picture, or plain text to edit | you open a picture, a style sheet or a `.json` file | [FileView.vue](../app/src/editors/FileView.vue) |
| Without an editor | `dyadox render`, `build` and `diff` | [renderMode.ts](../app/src/renderMode.ts) |
| A single diagram in any web page | the tag `<dyadox-diagram>` | [embed.ts](../app/src/embed.ts) |

Which editor opens is decided in `editorKind` in [App.vue](../app/src/ui/App.vue), from the top entry of a stack: page, then the diagram in it, then a card in the diagram. Esc goes back one entry ([nav.ts](../app/src/ui/nav.ts)), and skips a `.viz` file that you only passed on the way to its single diagram.

## Folders of the repo

Most work happens in `app/src/`. The notes say what you find there:

<file-tree>
  app/: the product
    src/: the editor
      core/ [folder]: scanner, store, links, tree, languages
      plugins/: how components are read, drawn and edited as text
        graph/ [folder]: everything with boxes and arrows
        types = examples/ [folder]: the shipped diagram types
      editors/ [folder]: page editor, diagram editor, tables
      ui/ [folder]: windows, page tree, settings
      ai/ [folder]: the assistant and its tools
      lib.ts: the library for other web pages
    server/ [folder]: command line and daemon
    desktop/ [folder]: the desktop app in Rust
    tests/ [folder]: one program per test
    fixtures/ [folder]: handbooks and sample docs
    ci/ [folder]: templates for the pipelines of users
  docs = examples/ [folder]: example docs in English and German
  brand/ [folder]: logo and font
  plugin/ [folder]: commands and skills for AI agents
  internals/ [folder]: these docs
</file-tree>

## Where to find what these pages do not explain

| Part | Start with |
|---|---|
| The window: header, page tree, dialogs | [App.vue](../app/src/ui/App.vue) puts everything together; one file in `app/src/ui/` for each part of the window, such as [FileTree.vue](../app/src/ui/FileTree.vue), [CommandPalette.vue](../app/src/ui/CommandPalette.vue) or [SettingsDialog.vue](../app/src/ui/SettingsDialog.vue) |
| Search | [search.ts](../app/src/core/search.ts) ranks (BM25), [liveSearch.ts](../app/src/core/liveSearch.ts) keeps the index up to date |
| Editing tables | [mdTable.ts](../app/src/core/mdTable.ts) for the text, [tableEditView.ts](../app/src/editors/tableEditView.ts) for the cells |
| `dyadox build` | [build.ts](../app/server/build.ts) |
| `dyadox diff` | [diff.ts](../app/server/diff.ts) |
| `dyadox mcp` | [mcp.ts](../app/server/mcp.ts), most tools are in [toolSpecs.ts](../app/src/ai/toolSpecs.ts) |
| Printing and exporting pictures | [print.ts](../app/src/ui/print.ts), [exportImage.ts](../app/src/ui/exportImage.ts) |

Almost every file begins with a comment that says what it does.

## Files outside the docs

| File | Content |
|---|---|
| `~/.config/dyadox/settings.json` | Your settings, normally only what differs from the default. |
| `~/.config/dyadox/keybindings.json` | Your own keys. |
| `~/.config/dyadox/ai.json` | Address, model and key of the AI service, readable only by you. |
| `~/.local/state/dyadox/token` | The secret of the command line, readable only by you. See [Login](How-it-works/Login.md). |
| `~/.local/state/dyadox/projects.json` | Docs folders you have opened. |
| `~/.local/state/dyadox/projects/` | One file per docs folder: last pages, and whether you trust it. |
| `~/.local/state/dyadox/state.json` | What the app remembers for all docs, for example the last commands. |
| `~/.local/state/dyadox/daemon.json` | Port and process number of the running daemon. |
| `~/.local/state/dyadox/daemon.log` | What the daemon reported. Look here first if it does not start. |

`XDG_CONFIG_HOME` and `XDG_STATE_HOME` move these folders. That is useful for tests, because then your own settings stay untouched. The desktop app does not use these files. It has a folder of its own, on Linux `~/.config/dev.dyadox.desktop`.

## The `dyadox` command

`dyadox --help` explains every option. These are the commands a developer meets first:

| Command | What it does |
|---|---|
| `dyadox [folder]` | Opens the docs in a window, and starts the daemon if none is running |
| `dyadox status`, `dyadox stop` | Shows whether the daemon is running, and ends it |
| `dyadox init`, `dyadox new` | Sets up a docs folder, and creates a page from a template |
| `dyadox check` | Finds mistakes without a browser. [How a pipeline finds a broken diagram](How-it-works/Checking.md) |
| `dyadox render` | Draws a page as an image and measures it |
| `dyadox drift` | Names pages whose code has changed |
| `dyadox diff` | Shows each changed diagram before and after, for a pull request |
| `dyadox build` | Makes a static website of the docs |
| `dyadox types` | Updates copied diagram types. [How a YAML file becomes a diagram type](How-it-works/Diagram-types.md) |
| `dyadox docs` | Writes `AGENTS.md`, the instructions for AI agents, from the types in the docs |
| `dyadox mcp` | Gives the docs to an AI client as tools: read, change, check, draw |
| `dyadox convert`, `dyadox adr import` | Turns Mermaid blocks into Dyadox diagrams, and takes over decisions made with adr-tools |

## Commands for work

All of them run in `app/`.

| Command | What it does |
|---|---|
| `npm run dev` | The editor from source, with the German example docs. `DOCS=<folder>` opens another folder. |
| `npm run dev:en` | The same with the English example docs |
| `npm test -- <name>` | One test, or several names |
| `npm test` | All tests except accessibility |
| `npm run test:a11y` | Accessibility: keyboard, contrast, screen reader |
| `npm run typecheck`, `npm run lint` | Types and rules |
| `npm run build` | The app, the command line, the embedded view and the library |
| `npm run build:cli` | Only the command line. `dyadox` runs the built file and not the source. |
| `npm run catalog` | New versions for changed diagram types. See [the guide](Guides/New-diagram-type.md). |

## Environment variables

| Variable | Effect |
|---|---|
| `DYADOX_PORT` | Port of the daemon, normally 5180 |
| `DYADOX_BROWSER` | Browser for the window, and for pictures if the next one is not set (not Vivaldi) |
| `DYADOX_RENDER_BROWSER` | Browser for pictures |
| `DYADOX_IDLE_MS` | How long the daemon stays without a window, in milliseconds |
| `DYADOX_TEST_JOBS`, `DYADOX_TEST_RUNS` | How many tests, and how many full test runs, are active at the same time |

## More to read

- [The format](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/app/FORMAT.md): every rule of pages, components and `layout.json`
- [The handbook](https://github.com/d4rkm0nkey/dyadox-editor/tree/main/app/fixtures/handbook-en): the same for people who write docs
- [The desktop app](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/app/desktop/README.md): how it is built, what it may do
- [Contributing](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/CONTRIBUTING.md): how to report a problem
- [Security](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/SECURITY.md): how to report a vulnerability privately
