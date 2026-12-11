# Decisions and templates

Many teams record architecture decisions as **ADRs** (Architecture Decision Records): a short page per decision with context, options, decision and consequences. In Dyadox an ADR is a perfectly normal page. Four general building blocks make working with them convenient, and they work just as well for meeting notes, runbooks or fact sheets:

| Building block | What for | Section |
|---|---|---|
| Page templates | new page with a running number, date and skeleton | [Templates](#templates) |
| `<page-list>` | an overview of a folder that maintains itself | [Page list](#page-list) |
| Properties bar | status, date and “supersedes” visible at the top of the page | [Front matter](#front-matter-and-status) |
| Backlinks | “Linked from” at the end of every page | [Backlinks](#backlinks) |

## All decisions

This table is not typed by hand. It is built from the pages in the folder `Decisions/`, newest first:

<page-list from="Decisions" columns="number, title, status, date, deciders" sort="-number"></page-list>

Create a new decision (see [Templates](#templates)): it appears here immediately.

## Templates

A template is a page in the folder `templates/` with the key `template:` in its front matter. In the tree, templates are listed at the bottom in their own section **Templates**. This handbook comes with three: “Decision (ADR)”, “ADR (Nygard)” and “Meeting”.

**Creating a page from a template**

- in the tree, **⋯** on a page or folder → *New page from template …*
- or the command palette (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>) → “New page from template”
- or in the terminal: `dyadox new decision "Pulsar instead of Kafka"`

In the dialog you choose template, title and folder. Below it you already see the file name, e.g. `Decisions/0006-pulsar-instead-of-kafka.md`. For templates with a status you can directly state which decision the new one **supersedes**. Its status is then set to “superseded”, in the same undo step.

**This is what a template looks like** (shortened, in full in `templates/decision.md`):

```markdown
---
template:
  title: Decision (ADR)
  description: Architecture decision following MADR, with a running number
  folder: Decisions
  name: "{{number}}-{{title|slug}}"
  digits: 4
status: proposed
date: "{{date}}"
deciders: ["{{author}}"]
---
# {{number|number}}. {{title}}

## Context and problem
…
```

| Field under `template` | Meaning |
|---|---|
| `title`, `description` | name and description in the dialog and in `AGENTS.md` |
| `folder` | suggested target folder; if missing, the entry you are on in the tree |
| `name` | pattern for the file name without `.md` |
| `digits` | digits of the number, padded with zeros (default 4) |

| Placeholder | Value |
|---|---|
| `{{title}}` | the title from the dialog |
| `{{number}}` | highest number at the start of the file names in the target folder plus 1 |
| `{{date}}` | today as `YYYY-MM-DD` |
| `{{author}}` | your name from the Git configuration |
| Filters `\|slug`, `\|number`, `\|lower`, `\|upper` | for file names, without leading zeros, lower case, upper case |

The key `template:` is dropped when the page is created; everything else is kept. You create your own template in the tree via **⋯** on **Templates** → *New template*.

## Page list

`<page-list>` shows the pages of a folder with values from their front matter. This works for any kind of page, not just decisions.

**Only what currently applies**, as a list:

<page-list from="Decisions" where="status=accepted" view="list" columns="title, status, date"></page-list>

**As a board** (Kanban), one column per status:

<page-list from="Decisions" view="board" columns="title, date, deciders"></page-list>

This is how it looks in the text:

```html
<page-list from="Decisions" columns="number, title, status, date, deciders" sort="-number"></page-list>
<page-list from="Decisions" where="status=accepted" view="list" columns="title, status, date"></page-list>
<page-list from="Decisions" view="board" columns="title, date, deciders"></page-list>
```

| Attribute | Meaning | Default |
|---|---|---|
| `from` | folder, relative to the page; several separated by commas | the folder of the page itself (`X.md` → `X/`) |
| `columns` | keys from the front matter or `number`, `title`, `path`, `links`; `date:Decided` changes the heading | `title` and keys that half of the pages have |
| `sort` | column, with `-` descending; several separated by commas | order as in the tree |
| `where` | `status=accepted\|proposed`, `status!=superseded`, `owner` (set), `!supersedes` (empty); several separated by commas | all pages |
| `group` | groups by a column | none, `status` for `board` |
| `view` | `table`, `list`, `cards` or `board` (one column per group, display only) | `table` |
| `depth` | how many levels of subfolders are included | `1` |
| `empty` | text when no page matches | “No pages.” |

Editing also works with the mouse: **✎ Edit** on the list opens the attributes as a form.

## Front matter and status

At the top of every page with front matter there is a slim bar: the status as a colored badge, date, people involved, and paths to other pages as links. Open [decision 4](Decisions/0004-pulsar-instead-of-kafka.md) and [decision 2](Decisions/0002-kafka-for-all-events.md) and compare:

- Decision 4 has `supersedes: [0002-kafka-for-all-events.md]` in its front matter. The bar shows “Supersedes: 2. Kafka for all events”.
- Decision 2 shows “Superseded by: 4. Pulsar instead of Kafka”, also as a band above the page. That is not in its file; Dyadox finds it through the backlink. A rejected page gets a band as well.
- In the tree, the breadcrumbs and the search, a page with a number in its file name and a status shows as “2 · Kafka for all events”, with a dot in the look of its status.
- When the bar is collapsed, the status stays visible. A click on the badge opens a menu to change the status. A click next to it shows the front matter as text.
- Expanded, a click on any other value turns it into an input field, a date into a date field. Lists such as the deciders are comma separated in it. Enter or a click elsewhere saves, Escape discards, an empty field removes the entry. Only that one line of the front matter changes.

**Statuses** are free words. These have a built-in look:

| Look | Words |
|---|---|
| open, dashed | proposed, draft, open |
| in force, green | accepted, active |
| rejected, red | rejected |
| done, orange | deprecated, superseded |

The German forms (angenommen, abgelöst …) work as well. Your own statuses get their look in `theme.css` via the class `.s-<word>`, e.g. `.sd-status.s-waiting { background: var(--doc-warning-bg); }`. With `properties: false` in the front matter you hide the bar for a page.

**Paths in the front matter are links.** A value ending in `.md` is treated like a link in the text: `dyadox check` reports it if the page is missing, and Dyadox updates it when you rename or move the page.

## Backlinks

At the end of every page there is a collapsed **Linked from** section: all pages that point to it, with the heading under which the link appears. Look at the end of [decision 3](Decisions/0003-postgres-per-service.md): decision 5, which refers to it, is listed there.

The same list is available in the command palette under “Linked from …”, with a jump to the page. The column `links` in `<page-list>` counts the backlinks.

## Checks and pipeline

`dyadox check` knows these findings about it:

| Code | Level | Finding |
|---|---|---|
| `supersedes-status` | Warning | The page is superseded, but its status does not say so. `dyadox check --fix` sets it. |
| `number-duplicate` | Error | Two pages with the same number in a folder with a numbered template, e.g. from two branches |
| `template-placeholder` | Error | `{{title}}` or similar is still in a page |
| `frontmatter-link` | Error | A path in the front matter points nowhere |
| `page-list-from` | Error | `<page-list from="…">` points to a folder that does not exist |
| `page-list-column` | Warning | A column that none of the pages has, with a suggestion for typos |

**Decisions speak up when the code deviates.** If the front matter says `covers: src/Messaging/**`, `dyadox drift` reports in the MR: “src/Messaging/Client.cs has changed … does the decision still apply?” For superseded and rejected decisions it reports nothing anymore.

## AI agents

`dyadox docs` writes a section “Templates” into `AGENTS.md`. It describes how an agent creates new pages with `dyadox new`. For templates with a status it also contains the rules for decisions: read existing ones, do not rewrite accepted ones but supersede them, create new ones with the status “proposed”. In the Claude Code plugin, `/dyadox:entscheidung <topic>` creates a decision with context from the conversation and the code.

## Importing ADRs from adr-tools

Repos with ADRs from adr-tools have no front matter; the status is in the text under `## Status`. `<page-list>` reads it anyway: the status from “## Status” and the date from a line `Date: …`. So an overview works right away, without touching a file.

If you want to add the front matter anyway:

```text
dyadox adr import doc/adr            shows what would change
dyadox adr import doc/adr --write    writes status, date and supersedes into the front matter
```

The text of the ADRs stays unchanged. For new ADRs in the same style there is the template “ADR (Nygard)” (`dyadox init --templates adr-nygard`).
