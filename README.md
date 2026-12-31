<p align="center"><img src="brand/dyadox-logo.svg" alt="Dyadox" width="420"></p>

# Dyadox

*[Deutsche Fassung](README.de.md)*

**Technical docs in the Git repo that are correct and look consistent, whether you write them yourself or your AI agent does.**

Dyadox is a format and a tool for technical docs next to the code: Markdown with diagrams as short text, given one look by a shared theme. The docs are plain files, change in the same merge request as the code, and stay readable as raw text in GitLab, GitHub or the terminal.

Dyadox does not need AI. Everything an agent can do, you can do yourself, in the editor or on the command line. If you work with agents, they get the same tools in a form they understand.

```markdown
<!-- Loans.md -->
## Loan context

![Loan context](Loans/context.viz)

Reminders are sent asynchronously, see [Reminders](Loans/Reminders.md).
```

The file `Loans/context.viz` holds, for example, a C4 diagram in shorthand and, if you like, free-form HTML next to it. The folder `Loans/` belongs to the page `Loans.md`. In the app both appear as **one** entry that is page and folder at the same time.

## What Dyadox checks for you

These commands are the same for people, pipelines and agents:

| Command | What it does |
|---|---|
| `dyadox check` | finds broken links, unknown components, wrong attributes and mistakes in the shorthand, with line and suggestion; points out pages that mention code only in the text and are therefore invisible to `drift` |
| `dyadox render` | shows a page or diagram as an image and reports overlaps, clipped parts and contrast that is too low |
| `dyadox diff` | shows diagrams before and after, as a list and as images for the merge request; new, changed and removed parts are marked in color |
| `dyadox drift` | reports pages whose code has changed without the page being adjusted; with `--all` also what was overlooked in earlier merge requests |
| `dyadox build` | builds a static site with navigation |
| `dyadox publish` | checks the docs and sends them to a Dyadox Hub, which shows them as a repo space |

## Without AI

- **Editor:** edit pages and diagrams as text or with the mouse. The interface writes only minimal changes to the text, so the diff in the merge request stays small.
- **Keyboard:** every action is a command in the palette, and the whole app works without a mouse, with a Vim mode if you want it.
- **Pipeline:** `dyadox check` runs in GitLab CI or GitHub Actions and reports as Code Quality, SARIF or JUnit.
- **No data leaves your computer:** the local version has no built-in AI and sends nothing to other services.

## With AI

| Way | For whom |
|---|---|
| `AGENTS.md` from `dyadox init` | every agent with access to files (Codex, Cursor, Copilot, Claude) |
| Claude Code plugin | Claude Code: instructions, a check after every change, commands such as `/dyadox:aktualisieren` (update the docs after code changes) |
| MCP server `dyadox mcp` | every MCP client, even without access to files (Claude Desktop): search, read, change with a check, diagrams as images |

The agent writes the docs in the same merge request as the code and gets the findings of `check` back after every change. People read, check and correct in the editor or in the review.

## Get started

Installation, setup and all commands: [app/README.md](app/README.md). Claude Code plugin: [plugin/README.md](plugin/README.md) (German). Building it yourself: [app/CONTRIBUTING.md](app/CONTRIBUTING.md) (German).

There are example docs to try out in English in [examples/en](examples/en) and in German in [examples/de](examples/de). `dyadox handbook` also creates a handbook that shows every kind of diagram with an example.

## Bugs and ideas

Something is broken, unclear or missing? [Open an issue](https://github.com/d4rkm0nkey/dyadox-editor/issues/new/choose), in English or German. Dyadox does not accept pull requests from outside, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Principles

1. **One format for everything.** Markdown, component tags and HTML can be mixed freely.
2. **Content, not presentation.** The docs say *what* is true. *How* it looks is up to components and theme.
3. **Open at the top.** If you want more, you can always write your own HTML, CSS and JavaScript.
4. **Consistent through reuse.** A new diagram type is built once as a component and then looks the same everywhere.
5. **Plain files.** The folder also works in Obsidian, VS Code and GitLab without detours.
6. **Text is the source.** The interface is only a second view and writes minimal changes to the text.
7. **Readable without a tool.** The docs make sense even as raw text in GitLab or the terminal.
8. **Feedback instead of guessing.** Whoever writes, person or agent, learns at once whether it is correct and how it looks.
9. **AI is an option, not a requirement.** Every feature works without AI.

## License

Apache License 2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE). This covers the local editor, command line, format, renderer, Claude Code plugin and CI templates. Server and cloud are separate, closed products.
