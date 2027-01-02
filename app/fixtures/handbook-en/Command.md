# Command

## `dyadox` in the terminal

You open Dyadox like VS Code with `code .`:

```bash
cd my-service && dyadox     # opens docs/ in the Git root, otherwise the current folder
dyadox ../other-docs        # another folder, its own window
dyadox -n                   # new window, even if the project is already open
dyadox handbook             # this handbook (creates ~/Dyadox-Handbook)
dyadox status               # is Dyadox running?
dyadox stop                 # stop the background process
dyadox --help               # all options
```

The first call starts a background process on `127.0.0.1:5180`. It can only be reached from your own computer. The window is Chrome, Edge or Chromium in app mode, otherwise your default browser. Without an open window the process ends after one minute.

| Environment variable | Effect |
|---|---|
| `DYADOX_PORT` | a different port, in case 5180 is taken |
| `DYADOX_BROWSER` | a specific browser for the app window |

## Starting your own docs

Every folder is a documentation. Create one, put a `README.md` into it and run `dyadox` inside. For a Git project use a folder `docs/` in the repository: then `dyadox` finds it from every subfolder.

For an existing repo, `dyadox init` sets everything up: start page, diagram types, the template for decisions, `theme.css` and `AGENTS.md`.

## Publishing as a website

`dyadox build --out public` turns the docs into a static website with navigation. Next to every page lies its Markdown under the same address with `.md`; at the top of the page “Markdown” and “Copy as Markdown” lead to it, so readers can hand a page to an assistant. `llms.txt` lists all pages for AI tools, `llms-full.txt` holds them in one file. With `--no-html` only the Markdown and the llms files are made, without a browser.

If your docs contain [their own scripts](Visuals/Custom-HTML.md), `dyadox build`, `render` and `diff` run them only if you have allowed scripts for the folder in the app. In a pipeline the option `--allow-scripts` does that. Use it only for docs you trust: a script can read every text file in the Git repo and send it anywhere.

## Sending to a Dyadox Hub

`dyadox publish docs` checks the docs like `dyadox check`, packs them and sends them to a Dyadox Hub. The hub shows them as a repo space: read, search and comment in the hub, editing stays in the repo. Which space it is comes from `dyadox.yml` in the docs folder (`space: my-service`); name, parent space, visibility and groups with roles can be there too, and the hub takes them as a proposal. The address of the hub comes from `--hub` or `DYADOX_HUB`, the publish token of the space from `--token` or `DYADOX_TOKEN`.

The command is meant for the pipeline. The hub serves ready templates under `/ci/gitlab.yml` and `/ci/github.yml`; `dyadox publish` reads commit, branch and the address for editing in the repo from GitLab CI and GitHub Actions itself. On errors in the check, in `dyadox.yml` or when the hub rejects the package it ends with code 1. `--dry-run` only checks and packs.

## Embedding in other pages

For portals like Backstage or a wiki the diagrams are available as a web component. The package contains the folder `dist-embed/` for that (from the repo: `npm run build:embed`). Put it on the server of the page and include the script:

```html
<script type="module" src="/dyadox/dyadox-embed.js"></script>

<dyadox-diagram src="/docs/architecture.viz"></dyadox-diagram>

<dyadox-diagram><script type="text/plain">
<flow>
  Order -> Check -> Shipping
</flow>
</script></dyadox-diagram>
```

`src` loads a `.viz` file with its `layout.json`; without `src` the element draws the shorthand in its `<script type="text/plain">`. Step player and tag filter work as in the app. A link to a page of the docs leads to the built page (`Page.md` → `Page.html`, relative to the `.viz` file), so it fits when the output of `dyadox build` lies next to it. The shipped diagram types apply, not your own from `components/`. Colors come from the `--doc-*` variables, which the page can override. Serve the folder from the same server as the page: the layout is computed in a web worker, and the browser loads that only from the page's own server.

## Comparing diagrams in a merge request

`dyadox diff` compares the diagrams with the target branch and writes a report with images before and after. New elements, groups and connections are marked green, changed ones yellow, removed ones red in the before image.

## Pages from templates

```bash
dyadox new decision "Pulsar instead of Kafka"    # creates Decisions/0006-pulsar-instead-of-kafka.md
dyadox new meeting "Planning Q1" --folder Team/Meetings
dyadox new decision "New search" --supersedes Decisions/0005-search-with-opensearch.md
dyadox adr import doc/adr                        # take over ADRs from adr-tools (preview, --write writes)
```

The command prints the path of the new page, with `--json` also the number. More on this under [Decisions and templates](Decisions.md).

## Settings

All settings are in one dialog: via the gear at the top right or with <kbd>Ctrl</kbd> + <kbd>,</kbd>. There you choose, among other things, the color scheme (like the system, light or dark), the language, the default view for new windows, the width of the pages, line numbers (also relative like `relativenumber` in Vim), the shortcut preset and the Vim mode. Changes apply immediately. Every single setting is also available as a command in the command palette, for example “Color scheme: dark”.

Everything is stored as a file and can also be edited by hand:

| File | Content |
|---|---|
| `~/.config/dyadox/settings.json` | settings from the dialog; only what differs from the default |
| `~/.config/dyadox/keybindings.json` | your own keyboard shortcuts |
| `~/.config/dyadox/ai.json` | connection to your own AI (readable only by you) |
| `~/.local/state/dyadox/` | what Dyadox remembers, e.g. recently opened pages; plus `daemon.log` |

## Feedback

This is a proof of concept. What doesn't work, what is missing, what do you like? Just write it on a new page in this handbook and send it back.
