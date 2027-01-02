---
name: dyadox
description: Write and change docs in the Dyadox format (Markdown with diagram components such as <c4-context>, <flow>, <sequence>, .viz files, diagram types in components/*.plugin.yaml). Use it whenever pages, diagrams or diagram types are written or changed in a folder with components/*.plugin.yaml, .dyadox/ or an AGENTS.md that contains “dyadox:begin”, or when the user mentions Dyadox.
---

# Docs with Dyadox

Dyadox docs are Markdown with diagrams embedded as tags. The content of a tag is a short description in text, not a drawing. The look comes from the theme and the diagram type, which is why everything looks consistent.

## Read first

1. `AGENTS.md` in the docs folder: rules and **all available components** with attributes, syntax and example. Use only these tags.
2. If the file is missing, `dyadox docs --stdout <docs-folder>` prints the same content.
3. Look at an existing page nearby to pick up language, tone and structure. Write in the language the docs are written in, not in the language of these instructions.

## Steps

1. **Choose the right type.** Context of a system: `c4-context`. Building blocks inside it: `c4-container`, `c4-component`. Process with decisions: `flow`. Who calls whom in which order: `sequence`. Data: `erd` or `classes`. Numbers: `kpi`, `bars`. Planning: `timeline`, over days and weeks `gantt`. Branches and releases: `git-graph`. Only use types that are listed in `AGENTS.md`; it also says when to use which one.
2. **Write.** Small diagrams go straight into the page, larger ones into `X/name.viz` next to the page `X.md`, embedded with `![Title](X/name.viz)`.
3. **Check.** After every change a hook checks the file automatically and reports mistakes with line and suggestion. Fix all errors and warnings before you go on. Without the hook, run it yourself: `dyadox check <file> --json`.
4. **Look at it.** After every new or changed diagram, run `dyadox render <file>` (a `.viz` file, or the n-th diagram of a page with `--block n`) and look at the PNG. The findings below it name what is easily missed in the image: overlaps, cut-off text, too wide, too little contrast. Fix overlaps and cut-off text (shorter names and labels, different grouping, `direction`). Only report “too wide” and contrast problems of the theme, do not work around them with colors in the page. If `render` finds no browser, skip this step and tell the user. If it says that scripts did not run, tell the user too and go on without them. Never add `--allow-scripts` yourself: a script in the docs can read the whole repo, so only the user decides that.
5. **Summarize for people.** If diagrams have changed, run `dyadox diff <docs-folder>` before you report that you are done. The output lists new, removed and changed elements per diagram. Check that it contains only intended changes, and give the user the path to `.dyadox/diff/report.md` (images before and after). If you have changed code, `dyadox drift <docs-folder>` shows which pages belong to it and have not been adjusted yet; `--fix` moves shifted `lines="…"` along.
6. **Check all docs** before you report that you are done: `dyadox check <docs-folder>`. Renamed or moved pages otherwise break links on other pages.

## Rules that are often forgotten

- **One paragraph = one line.** No hard line breaks in running text, list items and quotes. Code blocks, tables and the content of diagrams stay line by line.
- **No colors and no inline styles** in pages. For emphasis, use the kinds in brackets (`Name [external]`) of the diagram type.
- **Same name = same element.** For two elements with the same name: `r1 = Reader [person]`, then `$r1 -> …`.
- **Include code instead of copying it:** `<code-file src="../src/File.cs" lines="40-72"></code-file>`. Paths are relative to the page.
- **Pages and folders:** subpages of `X.md` are in `X/`. A folder without a page of the same name is unusual.
- **Links are relative** to the current file, anchors are the headings in lowercase with hyphens.

## New pages from templates

If there is a `templates/` folder in the docs, create new pages of these kinds with `dyadox new <template> "Title"`, not by hand: number, date and skeleton are then right. The templates are listed in the section “Templates” of `AGENTS.md` (“Vorlagen” in German docs). For decisions (ADRs) there is `/dyadox:decision`. Do not rewrite accepted decisions, supersede them with a new one through `--supersedes`.

## New diagram type

Only if no existing type fits: `/dyadox:new-component`. Then `dyadox docs`, so that `AGENTS.md` knows the type.

## What you do not do

- No PlantUML or D2 blocks, and ` ```mermaid ` only on pages that people also read on GitHub, GitLab or in another Markdown viewer (a README, for example): these draw Mermaid themselves and show only the text of the Dyadox types. From version 0.3.0 on, Dyadox draws Mermaid too, and `dyadox check` reports blocks that Mermaid cannot read. Leave existing Mermaid blocks as they are unless the user wants Dyadox diagrams; `dyadox convert <file> --write` converts the types it knows (such as `flowchart` into `<flow>`).
- Do not write coordinates into the shorthand. People set positions by dragging in the app, they are stored in `layout.json`.
- Do not change `AGENTS.md` by hand between the markers `dyadox:begin` and `dyadox:end`.
