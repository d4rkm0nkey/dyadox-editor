<p align="center"><img src="brand/dyadox-logo.svg" alt="Dyadox" width="420"></p>

# Dyadox

*[Deutsche Fassung](README.de.md)*

**Technical docs in the Git repo that are correct and look consistent, whether you write them yourself or your AI agent does.**

Dyadox is a format and a tool for technical docs next to the code: Markdown with diagrams as short text, given one look by a shared theme. The docs are plain files and change in the same merge request as the code.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/screenshots/returns-en-dark.png">
  <img src="brand/screenshots/returns-en.png" alt="The Dyadox editor with a page about returns: text on the left, next to it the process as a drawn flow chart">
</picture>

The diagram in the picture is these lines in the Markdown file:

```html
<flow direction="tb">
  Registered [start] -> Label created
  Label created -> Received: parcel in warehouse
  Received [decision] -> Credit note: goods OK
  Received -> Clarification: damaged
  Clarification --> Credit note: goodwill
  Credit note -> Done [end]
</flow>
```

You change these lines or work in the drawing: adding, renaming and connecting elements changes the same lines. Only where you drag a box is stored next to the page, in `layout.json`. Larger diagrams get a file of their own and are embedded like an image: `![System context](Architecture/system-context.viz)`. The folder `Architecture/` belongs to the page `Architecture.md`, and in the app both appear as **one** entry that is page and folder at the same time.

Dyadox does not need AI. Everything an agent can do, you can do yourself, in the editor or on the command line. If you work with agents, they get the same tools in a form they understand.

## Status

Dyadox is young: the first release was on 31 December 2026, and one person maintains it.

- **Fixed:** the file format. [FORMAT.md](app/FORMAT.md) says what later versions must not change, and a test checks it with every change to the code.
- **Can still change before 1.0:** commands, options, the interface and the API for embedding the editor.
- **Tested on Linux:** the automated tests run only there. The command `dyadox` is written for macOS and Windows as well, but is not tested there automatically. The desktop app exists only for Linux so far.
- **Not released yet:** Dyadox Hub, the server for the docs of several repos. Only `dyadox publish` needs it.

## How this is built

Dyadox is built with AI. Claude writes most of the code, and the commits say so (`Co-Authored-By`). I decide what gets built and how it should behave, and I answer for what is released.

This is how it is checked:

- **By hand:** I try out the result and test the important functions myself.
- **By scenario:** in addition, I have Claude play through specific situations.
- **Automatically:** type check, lint and more than 130 test files, many of them in a real browser. They run for every pull request and on `main`, and a release is published only if all of them pass. You can see every run under [Actions](https://github.com/d4rkm0nkey/dyadox-editor/actions), or run them yourself with `npm run test:all` in `app/`.

If something is wrong anyway, please [open an issue](https://github.com/d4rkm0nkey/dyadox-editor/issues/new/choose).

## On GitHub and in other tools

The docs are text, so you can read them in every editor, in the terminal and in a diff. **Only Dyadox draws its own diagram types.** On the rendered page, GitHub runs the lines of such a diagram together into one paragraph, and an embedded `.viz` file appears as a broken image with a link to the file.

For pages that people read there, use Mermaid: a ` ```mermaid ` block is drawn by GitHub, GitLab and Dyadox alike, in Dyadox in the colors of your theme. Both kinds can stand on the same page.

If people read your docs in the browser, build them as a site with `dyadox build`; templates for GitHub and GitLab Pages are in [app/ci](app/ci). For the review, `dyadox diff` creates images of the changed diagrams.

## What Dyadox checks for you

These commands are the same for people, pipelines and agents:

| Command | What it does |
|---|---|
| `dyadox check` | finds broken links, unknown components, wrong attributes and mistakes in the shorthand, with line and suggestion; points out pages that mention code only in the text and are therefore invisible to `drift` |
| `dyadox render` | shows a page or diagram as an image and reports overlaps, clipped parts and contrast that is too low |
| `dyadox diff` | shows diagrams before and after, as a list and as images for the merge request; new, changed and removed parts are marked in color |
| `dyadox drift` | reports pages whose code has changed without the page being adjusted; with `--all` also what was overlooked in earlier merge requests |
| `dyadox build` | builds a static site with navigation |
| `dyadox publish` | checks the docs and sends them to a Dyadox Hub, which shows them as a repo space (the hub is not released yet) |

The editor marks the same mistakes while you write, with a button that puts in what was probably meant.

## Without AI

- **Editor:** edit pages and diagrams as text or with the mouse. The interface writes only minimal changes to the text, so the diff in the merge request stays small.
- **Keyboard:** every action is a command in the palette, and the whole app works without a mouse, with a Vim mode if you want it.
- **Pipeline:** `dyadox check` runs in GitLab CI or GitHub Actions and reports as Code Quality, SARIF or JUnit.
- **Dyadox sends nothing on its own:** no account, no telemetry, no update check. Dyadox brings no AI of its own. The editor has a panel for an AI assistant, which stays idle until you enter the address of a service, local or with a provider. Then your questions and the pages the assistant reads go there. If a page embeds images or websites from other servers, they are loaded from there.

## With AI

| Way | For whom |
|---|---|
| `AGENTS.md` from `dyadox init` | every agent with access to files (Codex, Cursor, Copilot, Claude) |
| Claude Code plugin | Claude Code: instructions, a check after every change, commands such as `/dyadox:update` (update the docs after code changes) |
| MCP server `dyadox mcp` | every MCP client, even without access to files (Claude Desktop): search, read, change with a check, diagrams as images |

The agent writes the docs in the same merge request as the code and gets the findings of `check` back after every change. People read, check and correct in the editor or in the review.

## Get started

Installation, setup and all commands: [app/README.md](app/README.md). Claude Code plugin: [plugin/README.md](plugin/README.md). Building it yourself: [app/CONTRIBUTING.md](app/CONTRIBUTING.md) (German).

There are example docs to try out in English in [examples/en](examples/en) and in German in [examples/de](examples/de). `dyadox handbook` also creates a handbook that shows every kind of diagram with an example.

## Bugs and ideas

Something is broken, unclear or missing? [Open an issue](https://github.com/d4rkm0nkey/dyadox-editor/issues/new/choose), in English or German. Dyadox does not accept pull requests from outside, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Principles

1. **One format for everything.** Markdown, component tags and HTML can be mixed freely.
2. **Content, not presentation.** The docs say *what* is true. *How* it looks is up to components and theme.
3. **Open at the top.** If you want more, you can always write your own HTML, CSS and JavaScript.
4. **Consistent through reuse.** A new diagram type is built once as a component and then looks the same everywhere.
5. **Plain files.** You can open, search and change the folder with any other tool, such as VS Code or Obsidian.
6. **Text is the source.** The interface is only a second view and writes minimal changes to the text.
7. **Readable as raw text.** The docs make sense in an editor, in the terminal and in a diff, without Dyadox.
8. **Feedback instead of guessing.** Whoever writes, person or agent, learns at once whether it is correct and how it looks.
9. **AI is an option, not a requirement.** Every feature works without AI.

## License

Apache License 2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE). This covers the local editor, command line, format, renderer, Claude Code plugin and CI templates. Server and cloud are separate, closed products.
