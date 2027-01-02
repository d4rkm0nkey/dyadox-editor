# dyadox Editor

*[Deutsche Fassung](README.de.md)*

**Technical docs in the Git repo that are correct and look consistent, whether you write them yourself or your AI agent does.**

Technical docs as Markdown, with diagrams that are short text in the same document. The text says *what* is true. *How* it looks is up to diagram types and a shared theme. Everything is a plain file in the repo, next to the code, and changes in the same merge request. You write and draw in the editor, as text or with the mouse, or you leave the writing to an agent. Either way Dyadox tells whether the docs are correct: mistakes with line and suggestion, diagrams with layout findings, pages whose code has changed.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/d4rkm0nkey/dyadox-editor/main/brand/screenshots/returns-en-dark.png">
  <img src="https://raw.githubusercontent.com/d4rkm0nkey/dyadox-editor/main/brand/screenshots/returns-en.png" alt="The Dyadox editor with a page about returns: text on the left, next to it the process as a drawn flow chart">
</picture>

```markdown
## Loan context

<c4-context>
  Reader [person]: borrows books
  Loan portal: renew and reserve
  Catalog service: manages stock and due dates
  Reader -> Loan portal: renews
  Loan portal --> Catalog service: extend due date
</c4-context>

Reminders are sent asynchronously, see [Reminders](Loans/Reminders.md).
```

In an editor, in the terminal and in a diff this stays readable. In Dyadox it becomes a drawn diagram that you can edit. Other tools do not draw it: on the rendered page, GitHub runs the lines together into one paragraph. For pages that people read there, write a ` ```mermaid ` block instead, which GitHub, GitLab and Dyadox all draw. For readers in the browser, `dyadox build` makes a site.

Dyadox is young (first release on 31 December 2026). The file format is fixed, commands and the interface can still change before 1.0, and the automated tests run only on Linux. Most of the code is written by Claude. More about the [status](https://github.com/d4rkm0nkey/dyadox-editor#status) and [how it is built and checked](https://github.com/d4rkm0nkey/dyadox-editor#how-this-is-built).

## In 5 minutes

You need Node.js 20 or later and Chrome, Edge or Chromium. The browser serves as the app window and draws the images.

```bash
npm install -g dyadox

cd my-service
dyadox init          # creates docs/: start page, diagram types, theme.css, AGENTS.md
dyadox               # opens docs/ in a window of its own
```

**To get to know it:** `dyadox handbook` creates the handbook in `~/Dyadox-Handbook` and opens it. It shows every kind of diagram with an example and explains how to customize them.

**First diagram:** in the app choose **＋ Diagram**, pick a type, then **Insert**. Now change the shorthand, or drag, connect and label elements in the preview. Everything is saved automatically, into the Markdown file.

**Check:** `dyadox check` finds broken links, unknown components, wrong attributes and mistakes in the shorthand, with line and suggestion.

**Mermaid:** Dyadox draws ` ```mermaid ` blocks with Mermaid itself, all of its diagram types, in the colors of your theme. Take them for pages that people also read on GitHub or GitLab, which draw Mermaid too. In the editor you change them as text with a live preview. `dyadox check` reports blocks that Mermaid cannot read, and `dyadox convert --write` or the button in the editor turns a block into a Dyadox diagram (`flowchart`, `sequenceDiagram`, `pie`, `xychart`, `gantt` and `gitGraph`), which you can also edit with the mouse.

## Commands

```bash
dyadox [folder]                    # open docs (default: docs/ in the Git root, otherwise the current folder)
dyadox handbook                    # create and open the handbook
dyadox init [folder]               # set up docs; --templates decision,adr-nygard or none; --lang de for German docs
dyadox status | dyadox stop        # show / stop the background process

dyadox check [folder|file]         # check; --json for agents, --changed only what changed since the target branch
dyadox check --format gitlab --output gl-code-quality-report.json   # also: sarif, junit
dyadox check --fix                 # set the status of superseded decisions to "superseded"
dyadox docs [--check]              # write AGENTS.md from the diagram types, or check it

dyadox new <template> "Title"      # page from templates/<template>.md, e.g. dyadox new decision "Pulsar instead of Kafka"
dyadox new … --supersedes <page>   # the new decision supersedes an old one, whose status is set
dyadox adr import <folder> [--write]  # ADRs from adr-tools: take status and date over into the front matter

dyadox render <file> [--block n]   # page or diagram as PNG, with findings: overlap, clipped, too wide, contrast
dyadox diff [folder] [--base ref]  # diagrams before/after since the target branch, list and images for the merge request
dyadox drift [folder] [--fix]      # pages whose code changed without the page being adjusted
dyadox drift [folder] --all        # compare every page with its own last change: finds what earlier merge requests overlooked
dyadox build [folder] --out public # static site with navigation, plus llms.txt and llms-full.txt
dyadox mcp [folder] [--read-only]  # MCP server for AI clients (stdio)
dyadox mcp --tools                 # the reading tools as JSON (the hub embeds them)
dyadox convert [folder|file] [--write]  # convert Mermaid blocks to Dyadox diagrams (flowchart → flow, sequenceDiagram → sequence, pie and xychart → bars, gantt → gantt, gitGraph → git-graph)
dyadox convert [folder|file] --to mermaid  # the other way: graph and sequence diagrams as Mermaid, what is left out goes to stderr
dyadox publish [folder] --hub <url> --token <t>  # check, pack and send to a Dyadox Hub as a repo space (in the pipeline; the hub is not released yet)
```

`dyadox --help` shows all options. The commands and the interface are available in English and German.

`render`, the images of `diff` and the HTML of `build` need a Chromium browser. If Dyadox finds none, set `DYADOX_RENDER_BROWSER=/path/to/browser` or run `npx playwright install chromium-headless-shell`.

`npm run pack:cli` (in the repo) packs only the command line as `dist-cli/dyadox-cli.tgz`, without app and dependencies, about 0.7 MB. A Dyadox Hub serves this file at `/ci/dyadox-cli.tgz`, so that pipelines without access to npmjs.com can run `check` and `publish`. Commands that need the app, the handbook or the catalog of diagram types (opening, `init`, `types`, `render`, `build`) do not work with it.

## In the pipeline

Templates are in the package under `ci/` (`npm root -g` shows where):

| Template | What it does |
|---|---|
| `dyadox.gitlab-ci.yml` | add with `include:`. In the merge request: findings of `check` and `drift` as Code Quality notes in the diff, diagram changes before and after as an artifact or comment. On the default branch: check everything. |
| `dyadox.github-workflow.yml` | the same for GitHub Actions, findings as SARIF |
| `dyadox-pages.gitlab-ci.yml`, `dyadox-pages.github-workflow.yml` | docs as a static site on GitLab or GitHub Pages |
| `pre-commit` | Git hook: checks what changed before every commit |

## With AI agents

- `dyadox init` creates an `AGENTS.md`: rules and all diagram types with attributes and example. Codex, Cursor, Copilot and Claude read it.
- For Claude Code there is a plugin with instructions, a check after every change and commands such as `/dyadox:update` (update the docs after code changes). How to install it: [plugin/README.md](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/plugin/README.md).
- Decisions (ADRs): templates in `templates/`, `dyadox new` to create one, `<page-list>` as an overview, status and “superseded by” at the top of the page. The handbook shows this on the page “Decisions and templates”.
- Agents check their own work: `check --json` for mistakes, `render` for the image, `diff` for the summary, `drift` for pages that belong to the changed code.

### MCP server

`dyadox mcp <folder>` opens the docs to every MCP client, including those without access to files such as Claude Desktop. The agent searches and reads selectively (`search_pages`, `get_outline`, `read_section`), changes single places (`replace_text`, `replace_section`, `insert_text`, `create_page`) and gets the findings of `check` back after every change. `render` returns a page or diagram as an image with layout findings, `get_component_docs` the diagram types of the docs. With `--read-only` it only reads, checks and renders. Changes go straight into the files, and an open app shows them at once.

Claude Code:

```bash
claude mcp add dyadox -- dyadox mcp /path/to/docs
```

Claude Desktop and other clients (`claude_desktop_config.json` or the file of the client):

```json
{
  "mcpServers": {
    "dyadox": { "command": "dyadox", "args": ["mcp", "/path/to/docs"] }
  }
}
```

Without a folder the server takes the docs above the folder it starts in. Clients often start servers in the home folder, so it is better to always name the folder.

## Scripts and trust

Docs may contain their own HTML, CSS and JavaScript. JavaScript runs only once you trust the folder: a script in the app could read and change files, and a freshly cloned repo from someone else should not do that unnoticed. Until then Dyadox shows the content without scripts, and a button **Allow scripts in this folder**. Your decision is stored in your settings, not in the docs. To take it back, use the command palette (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>, “Stop trusting folder”).

`dyadox render`, `diff` and `build` follow the same decision and say which pages have scripts that did not run. In a pipeline, where there is no app, the option `--allow-scripts` allows them. A script can then read every text file in the Git repo and send it anywhere, so leave the option out where merge requests from strangers run.

## How to use it, in 2 minutes

On the Mac, <kbd>Ctrl</kbd> is <kbd>⌘</kbd>, <kbd>Alt</kbd> is <kbd>⌥</kbd> and <kbd>Shift</kbd> is <kbd>⇧</kbd>.

| I want to … | How it works |
|---|---|
| write a page | Click the page on the left and type. Markdown characters are visible only in the line with the cursor. Everything is saved automatically. |
| open a link | <kbd>Ctrl</kbd> + click |
| format text | Toolbar at the top (heading, bold, lists, table …), or select text and a menu appears. Shortcuts: <kbd>Ctrl</kbd>+<kbd>B</kbd>/<kbd>I</kbd>/<kbd>K</kbd>, <kbd>Ctrl</kbd>+<kbd>1</kbd>–<kbd>3</kbd> for headings |
| insert a diagram | **＋ Diagram**: all types with description, preview and cheat sheet; then **Insert** or **As separate file** (goes to `Page/name.viz`) |
| write diagram code | Suggestions appear as you type: components after `<`, attributes and values inside the tag, element names, arrows and tags in `[…]` inside the diagram. <kbd>Ctrl</kbd>+<kbd>Space</kbd> opens them at any time, <kbd>Tab</kbd> or <kbd>Enter</kbd> accepts. |
| edit a diagram | Move the mouse over it → **✎ Edit** |
| see the raw text of a block | Move the mouse over it → **</>** |
| add an element to a diagram | **＋ Element** or double-click an empty spot, then name it on the right. In the preview next to the code: **＋ Element** above the diagram or double-click an empty spot, then enter name and description. Inside a group it ends up in the group; if an element is selected, the new one is connected to it. |
| rename or delete an element | Double-click the element: in the graph editor the cursor goes to the name field on the right, in the preview next to the code a dialog opens (there you can also select it and press <kbd>Enter</kbd>). Delete in the dialog or with <kbd>Del</kbd>. |
| connect two elements | Click an element and drag the blue dot onto another one (also in the preview next to the code) |
| label or delete a connection | Double-click the line or its label: in the graph editor the cursor goes to the field on the right, in the preview next to the code a dialog opens (or click it and press <kbd>Enter</kbd>); delete in the dialog or with <kbd>Del</kbd>. After connecting, the dialog asks for the label right away. |
| move an element | Drag it, in the graph editor or directly in the preview next to the code. The position is remembered (📌). To release it: **Unpin position** in the graph editor, **Release position** in the dialog of the element in the preview, or <kbd>P</kbd> (<kbd>Shift</kbd>+<kbd>P</kbd> releases all). Lines route around the other boxes. |
| put custom HTML into an element | **＋ HTML content** in the graph editor |
| go back one level | <kbd>Esc</kbd> or the breadcrumbs at the top |
| select several elements | <kbd>Shift</kbd>/<kbd>Ctrl</kbd> + click, drag a frame on an empty area or press <kbd>Ctrl</kbd>+<kbd>A</kbd>. Dragging, arrow keys (bigger steps with <kbd>Shift</kbd>) and <kbd>Del</kbd> apply to all of them. |
| save a page as PDF | <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>P</kbd> or the printer button at the top; with subpages as one document with a table of contents. In the tree: **⋯ → As PDF …** |
| undo / redo | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd> or ↶ ↷ at the top right, for all editors and files |
| create, rename, delete a page | **⋯** on the entry in the tree (or right-click). Folder and links come along. |
| move a page | Drag the entry in the tree onto another page or folder |
| create a new diagram type | **＋ Diagram** → **New type …**. The workshop opens with a commented template. |
| customize an existing type | **＋ Diagram** → pick the type → **Customize type**. This creates a copy in `components/` that replaces the shipped type; deleting it brings the shipped one back. |

## Background process and settings

The first call of `dyadox` starts a background process on `127.0.0.1:5180` (`DYADOX_PORT`), every further call only registers the project. It accepts requests only from this computer and requires a sign-in that only the `dyadox` command hands out. The window is Chrome, Edge or Chromium in app mode (`DYADOX_BROWSER`), otherwise the default browser. Without an open window the process ends after one minute. Log: `~/.local/state/dyadox/daemon.log`.

| File | Content |
|---|---|
| `~/.config/dyadox/settings.json` | settings (Vim, keyboard layout, view, AI mode …), can also be edited by hand |
| `~/.config/dyadox/keybindings.json` | your own keyboard shortcuts |
| `~/.config/dyadox/ai.json` | connection to your own AI (with key, readable only by you) |
| `~/.local/state/dyadox/state.json` | what the app remembers across projects |
| `~/.local/state/dyadox/projects/*.json` | what the app remembers per docs folder (expanded folders, last opened, trust) |

## Embedding

### Diagrams on other pages

`dist-embed/dyadox-embed.js` (in the package, from the repo with `npm run build:embed`) shows diagrams on other pages, for example in Backstage: `<dyadox-diagram src="x.viz"></dyadox-diagram>`, or the shorthand in a `<script type="text/plain">` inside the element. With step player and links, without a server. Details are in the handbook under “Command”.

### The whole editor in your own page

`dist-lib/dyadox-editor.js` (from the repo with `npm run build:lib`) offers `mountEditor(element, { backend, commands, search, frame, actions, assistant, onOpen, onMissing })`. The editor itself knows no particular server. The interface is described in `src/lib.ts` and `src/core/backend.ts`, its version is `EDITOR_API`. Numbers in brackets say since which version something exists.

**Backend.** The page brings its own backend, for example for a server that keeps the docs in a database: reading and writing files (with versions, so that a change by someone else becomes a conflict instead of being overwritten), events for changes from outside, settings and keyboard shortcuts. If `readText` returns an error instead of `null` (“does not exist”), the file stays closed with the reason instead of appearing empty. With a backend without versions, the editor compares the file with what it read before every save and asks if someone else changed it; what changes between this look and the write is noticed only by a backend with versions.

**Commands and search.** Your own commands appear in the command palette, your own results (`search`) in the search. A search on a server answers with a promise; the palette then asks only after a short pause in typing and takes only the answer to the last input. `run()` on the mounted editor runs one of its commands.

**Frame and actions.**
- `frame` puts parts of the page into the frame: a narrow rail left of the sidebar, a header instead of the name and a part below the file tree.
- `actions` (6) adds entries to the “…” menu of the open file (`page`, with `mark` the button gets a dot) and to the file tree (`tree`, for one or more selected entries). `setActions()` changes them later, `setPanel()` shows an element of the page as a panel on the right.
- `deleteHint` replaces the sentence in the delete dialog that there is no way back, for example if the server has a trash.
- `onOpen` reports the open file, `onMissing` an address without a file (the page can then lead to the new place of a renamed page, for example).

**Read only.** With `readOnly` (a reason as text) the editor opens for reading only: pages appear in the reading view, commands that change something are missing, and a line above the content names the reason. `setReadOnly()` changes this later, for example if the license expires during work. `setReadOnly(reason, { label, run })` puts a button next to the reason.

**Working together.** If the backend brings `live` (4), several people edit open pages at the same time: changes go to a server as steps in the format of CodeMirror, the server decides their order and sends them to everyone else, without saving and without conflicts (`src/core/live.ts` has the protocol). Undo then takes back only your own changes, other people appear with name, cursor and their mode (Visual or Markdown, 5), and without a connection the changes wait in the browser (“Not connected”).

**Way of writing and color scheme.** `writingDefault` sets how people write who have not chosen yet (5). In the embedded editor the page asks “How do you want to write?”: `askWriting` is called once, after the first typing (9). With `colorScheme` the page applies the color scheme itself, also where the editor is not loaded (9).

**A single file.** `single: { path, openFolder }` (10) opens only one file without its folder, for example one from the computer: without the file tree and everything that needs further files. Whoever inserts an image or moves an element anyway gets a hint; its button calls `openFolder`, and the page mounts the editor again with the folder. Diagram types are otherwise in the folder `components/`; a single file uses the shipped ones, and with `shippedTypes: true` so does a folder that has none of its own.

**Saving and conflicts** (all 10). What is not saved is not lost silently: a failed save stays visible as “Not saved” and is tried again, and a change from outside does not replace your own text.
- `save()` names the files that could not be saved before you unmount, `textOf()` returns their text.
- `onConflict` leaves the question which version counts to the page. Without it the hint offers “Save mine anyway” and “Load the other version”; loading can be undone.
- `setSaveNote()` replaces “Saved” with your own note.
- `pending()` is true from the first keystroke until exactly this text is saved, also after an error, a lock, a conflict or a deleted file. The page needs no list of unsaved files of its own.
- `unmount({ discard: true })` drops what is not saved. A save that is already running cannot be called back, so its text may still arrive.

**Docs from others.** With `scripts: 'never'` (10) scripts from the docs never run, and trusting the folder is not offered. With `external: 'ask'` web panels, images and players load from other servers only after a click, addresses in CSS are dropped, and `theme.css` may set only the variables of the docs and the look of a status: useful for files from elsewhere, so that opening them tells nobody. `frameSources` names the sources that `<web-panel>` may show, the same as in the `frame-src` of the page.

**AI assistant.** `assistant` (8) gives the AI assistant the model of the page: the page takes messages and tools and answers with an OpenAI-compatible event stream. It can also supply results and pages of its other docs, which the assistant then reads and links under `space:…`. Conversation, tools and suggestions stay in the editor (`src/ai/host.ts`). Without `assistant` there is an AI assistant only if the backend has the service for it (`service('/api/ai/config')`).

## Bugs, ideas and license

Something is broken, unclear or missing? [Open an issue](https://github.com/d4rkm0nkey/dyadox-editor/issues/new/choose), in English or German. Dyadox does not accept pull requests from outside.

The file format is fixed, so that docs look the same with every future version: [FORMAT.md](FORMAT.md). Building, testing and structure of the code: [CONTRIBUTING.md](CONTRIBUTING.md) (German). License: Apache License 2.0, see `LICENSE` and `NOTICE`. License texts of the included third-party software: `THIRD-PARTY-LICENSES.txt` in every `dist*` folder.
