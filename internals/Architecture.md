---
title: Architecture
covers:
  - app/src/core/backend.ts
  - app/src/core/uiHost.ts
  - app/src/lib.ts
  - app/eslint.config.js
---
# Architecture

Dyadox has two halves: an editor in a browser window, and a program that gives it files. There are three such programs: a local server, a desktop app, and any web page that embeds the editor. The command line reads pages with the same code as the editor. This page shows the parts, who talks to whom, and which rules keep it that way.

## Dyadox stands between you and a folder

The database of Dyadox is a folder of text files, usually in the Git repo of the code it describes. Dyadox is only one of three who write there. In this picture only the box *Dyadox* is this program:

```mermaid
flowchart TB
  you(["<b>You</b><br>write and read docs"])
  git["<b>Git</b><br>history, branches, other people"]
  agent["<b>AI agent</b><br>writes files or uses tools"]
  pipeline["<b>Pipeline</b><br>checks the docs of a pull request"]
  dyadox["<b>Dyadox</b><br>edits, draws and checks"]
  docs[("<b>Docs folder</b><br>Markdown, diagrams as text, YAML, CSS")]
  you -->|edit| dyadox
  pipeline -->|runs dyadox check| dyadox
  agent -->|uses tools| dyadox
  agent -->|writes files| docs
  dyadox -->|reads and writes files| docs
  git -->|changes files on pull| docs
```

An editor that owns its data can load once and save when it likes. This one must expect at any moment that a file is different from what it has read.

## One editor, three ways to get files

The editor does not know where its files come from. It talks to an interface, `Backend`, and there are three providers, one for each arrow that leaves the editor:

```mermaid
flowchart TB
  you(["<b>You</b>"])
  subgraph dyadox [Dyadox]
    editor["<b>Editor</b><br>Vue and CodeMirror<br>knows the format"]
    cli["<b>Command line</b><br>Node.js<br>check, render, build, drift"]
    daemon["<b>Daemon</b><br>Node.js<br>files, events, login"]
    desktop["<b>Desktop app</b><br>Tauri, Rust<br>windows and files"]
  end
  host["<b>Host page</b><br>a web app with its own server"]
  docs[("<b>Docs folder</b><br>text files")]
  you -->|edit| editor
  you -->|run| cli
  cli -->|starts it| daemon
  editor -->|HTTP| daemon
  editor -->|calls into Rust| desktop
  editor -->|functions of the page| host
  daemon -->|reads and writes| docs
  desktop -->|reads and writes| docs
  cli -->|reads and writes| docs
```

| Who provides the files | How a conflict is found | Used for |
|---|---|---|
| **Daemon**, the local server that `dyadox docs/` starts | The editor reads the file again right before it saves, and compares | The normal local app |
| **Desktop app** | Every file has a version, the SHA-256 of its bytes. Rust refuses to save over another version | The same editor without a browser and without a server |
| **Host page** | The page decides. It can give versions, or order everybody's changes live | Dyadox as a part of another web app |

A `Backend` has to:

- list, read, write, rename and remove files, and create folders
- tell about changes by others
- give an address for a file, for example a picture
- store the preferences and the keys of the person

It can also offer live editing, several changes in one step, all texts at once, and services such as the AI. Without live editing or services the editor leaves the function out. The other two it does itself, file by file.

Read on in [How the desktop app saves without a server](How-it-works/Desktop-app.md), in the guide [Put the editor into your own web app](Guides/Embed-the-editor.md), and in [decision 9](Decisions/0009-the-editor-is-a-library-behind-a-backend-interface.md), which explains why there is such an interface.

## The format is read by the same code everywhere

`dyadox check` in a pipeline says “`<flow>`: Key $nope is not defined”. The function that finds this is the one that reads the diagram before the editor draws it. It runs once in Node and once in the browser. So the code that reads the format must not need a window, a button or even a page. A line between the folders keeps it that way:

![The lower layers run everywhere and know nothing of the upper ones](Architecture/layers.viz)

Sometimes a diagram needs something from above, for example the full-screen view. Then it does not import it. The app hands it in at the start (`provideUiHost` in [uiHost.ts](../app/src/core/uiHost.ts)). The desktop app and a page that embeds the editor hand in their backend in the same way, and such a page can also take over the question about a conflict.

`ui/` and `editors/` may import each other. They are two folders but one layer.

## Inside the editor, everything goes through the store

The store holds one text for each file. Others may have a copy to show it, but only the text in the store counts. In the diagram editor you can see this best, because it shows the same text twice, as a canvas and as a text pane. This is what happens when you rename a box on the canvas:

```mermaid
sequenceDiagram
  autonumber
  participant Canvas
  participant Store
  participant Text as Text pane
  participant Backend
  Note over Canvas: you rename a box
  Canvas->>Store: change of text
  Store-->>Text: new text, apply the difference
  Store-->>Canvas: new text, draw again
  Note over Store: 350 ms without another change
  Store->>Backend: save
```

For a change of the text, the canvas does not talk to the text pane, and it does not draw the new name by itself. It gets its own change back from the store, like everybody else. So a change by the text pane, by undo or by another person in live editing needs no code of its own in the canvas. The one exception is a change by another program ([limits](Limits.md#you-can-lose-text)).

[Reference](Reference.md#views) lists all views and where their code is.

| Part | What it does | Explained in |
|---|---|---|
| Scanner | finds the components in a page and keeps their positions | [How a text becomes a page that knows its place](How-it-works/Text-to-page.md) |
| Diagram types | read the shorthand and draw it | [How a YAML file becomes a diagram type](How-it-works/Diagram-types.md) |
| Diagram editor | turns a click into a change of text | [How a click becomes one changed line](How-it-works/Editing-diagrams.md) |
| Page editor | hides the Markdown | [How the page editor hides Markdown](How-it-works/Page-editor.md) |
| Store | text, undo, saving | [How a keystroke reaches the disk](How-it-works/Saving.md) |

## The command line is the same code without a window

`dyadox` is one bundled file with no packages to install. Depending on the first word it is another program: it starts the daemon and opens a window, checks a folder, makes pictures, builds a static site, or gives tools to an AI agent (`dyadox mcp`). For pictures it starts a browser that is already on your computer and loads the web app in it, in a mode that only draws. See [How a pipeline finds a broken diagram](How-it-works/Checking.md).

## The AI assistant is optional and asks before it writes

Without a model in the settings, the assistant is off and sends nothing. With one, the assistant gets tools to search, read and change pages. Its changes do not go to the store. They are kept as a list of operations (“replace this text with that”), and you accept them per page (a setting can switch this off). If you have typed in the meantime, the operations are applied to the text as it is then. If one does not fit any more, nothing is written to that page and you are told ([changes.ts](../app/src/ai/changes.ts)).

## Rules that hold this together

| Rule | What breaks without it | Who checks it |
|---|---|---|
| `core/` and `plugins/` import nothing from `ui/` and `editors/` | `dyadox check` and built sites would need the whole interface | ESLint, in `npm test`, for normal imports |
| In `src/`, files go only through the backend, and services such as the AI only through `serviceUrl` | An embedding page would call addresses that it does not have | Nobody. [backend.test.ts](../app/tests/backend.test.ts) looks only for the addresses of one other server |
| No packages at runtime | `npx dyadox` in a pipeline would first install a tree of packages | The bundle, see [decision 6](Decisions/0006-no-runtime-dependencies-pictures-come-from-an-installed-browser.md) |
| Files of format 1 mean the same forever | An update would change docs that nobody touched | [format.test.ts](../app/tests/format.test.ts) |
| The first load stays small | The app would open slowly, and nobody would know since when | [size.test.ts](../app/tests/size.test.ts), after a build |
