---
title: How a Mermaid block gets the colors of your docs
covers:
  - app/src/core/mermaidElement.ts
  - app/src/core/mermaidDraw.ts
  - app/src/core/mermaidTheme.ts
  - app/server/checkMermaid.ts
  - app/src/editors/MermaidEditor.vue
---
# How a Mermaid block gets the colors of your docs

A code block with the language `mermaid` is drawn by [Mermaid](https://mermaid.js.org) itself, a library that GitHub and GitLab use as well. So one block is a picture in all three places. Dyadox adds nothing to the block. It only gives Mermaid the colors of your docs, in a way that also works when they change.

## One block, three programs

GitHub and GitLab do not know `<flow>` and show its text. They draw this block, and so does Dyadox:

```mermaid
flowchart LR
  order[Order received] --> stock{In stock?}
  stock -->|yes| ship[Ship]
  stock -->|no| buy[Reorder]
  buy --> ship
```

It works everywhere because it is plain Mermaid. Dyadox must therefore keep everything of its own out of it: no color, no position. But drawn as it comes, the boxes would be violet, next to diagrams that have the colors of your docs, and too bright in dark mode.

## A theme with fixed colors is not enough

Mermaid has themes, so you could hand it your colors before it draws. But the colors of docs are not fixed. They are CSS variables: each has a value for light and one for dark, and a `theme.css` in the docs can change them. A website made by `dyadox build` contains one drawing, and the reader decides later whether it is light or dark. With fixed colors, each block would have to be drawn twice, and again after each change of the theme.

## Names instead of colors

Mermaid 13 writes most colors into its drawing as a name with a default. This is from the block above:

```text
--_mb: var(--mermaid-mainBkg, #f0f1fe)
```

The color of a box is “`--mermaid-mainBkg`, or `#f0f1fe` if nobody has set it”. So Dyadox sets it, to another variable:

```css
--mermaid-mainBkg: var(--doc-surface);
```

`--doc-surface` is the color of boxes in all diagrams of the docs. If the page turns dark, the browser follows the names to the new value, and nothing is drawn again. The list of names is in [mermaidTheme.ts](../../app/src/core/mermaidTheme.ts).

**Some colors have no name.** The colors of curves and bars, for example, Mermaid takes from a list, and there it refuses `var()`. So Dyadox gives it a list of placeholders that no diagram would use, such as `#0d0a30`, and replaces them in the finished drawing by the variables of the docs (`paletteToTheme`).

**A block with a theme of its own keeps it.** With `%%{init: {"theme": "forest"}}%%` the author has chosen the colors. Dyadox leaves them alone and puts the drawing on white, or on dark for a dark theme.

## From the text to the page

1. The Markdown library meets the code block. [render.ts](../../app/src/core/render.ts) writes the element `<sd-mermaid>` in its place, with the text and its position in the file.
2. The first such element loads the library, and of its diagram types only those on the page. For the block above, these are about 200 KB, compressed. A page without Mermaid loads none of it.
3. Mermaid reads the text and draws an SVG.
4. The SVG is cleaned like HTML from the docs ([trust](Login.md#docs-from-strangers)), so a script in a block never runs, not even in a trusted folder. Mermaid itself is set to `strict`, which already leaves out scripts and callbacks.
5. The empty margin is cut to the size that other diagrams have, and the drawing appears.

The position from step 1 is for the button *Edit*. It opens [MermaidEditor.vue](../../app/src/editors/MermaidEditor.vue): the drawing above, the text below. You change only the text, and the drawing follows. If a line is wrong, the last good drawing stays, in pale, and the place is marked in the text.

## A mistake is a warning for one command and an error for the other

```text
$ dyadox check docs
Bad.md:5:8  Warning  Mermaid cannot read this block: Unclosed node label: the `[` has no
                     closing `]`. Add `]` to close it.
Bad.md:8:1  Warning  Mermaid has no diagram type "flowchrt" – the first word of the block
                     names the type, for example flowchart or sequenceDiagram
```

`check` asks the parser of Mermaid. It reports only a warning, because GitHub and GitLab have versions of their own, which may read a block that this one does not. For the same reason the editor marks the place in yellow and not in red. For `dyadox render` the same mistake is an error with exit code 1, because its picture is broken for certain.

The parser is a file of its own next to the command line, `mermaid.mjs` with 2.6 MB. Only docs with a Mermaid block load it, so `check` stays fast for all others.

## Mermaid or a type of Dyadox?

| | Mermaid block | Dyadox type, such as `<flow>` |
|---|---|---|
| On GitHub and GitLab | drawn | only its text |
| Change it | as text, with a live drawing | as text or with the mouse |
| Drag a box, play it step by step | no | yes |
| `dyadox check` | can Mermaid read it? | also names, links and attributes |

So the rule in the instructions for AI agents is: Dyadox types, and Mermaid on pages that people also read on GitHub or GitLab. The reasons are in [decision 13](../Decisions/0013-draw-mermaid-with-mermaid-itself.md).

You can change your mind later. *Convert to …* in the editor and `dyadox convert` turn a block into a Dyadox diagram. For this, [mermaid.ts](../../app/src/core/mermaid.ts) has a small parser of our own for six types: `flowchart`, `sequenceDiagram`, `pie`, `xychart`, `gantt` and `gitGraph`. What Dyadox has no notation for is left out, and the editor says so. The other direction is `dyadox convert --to mermaid`, for boxes and arrows and for sequences.

## Limits

- **`dyadox check` does not look at links in a block.** `click order "Orders.md"` works when you click on it. But if the page is missing, only `dyadox build` tells you, and if you rename the page, the link keeps the old name.
- **It can look different on GitHub.** The colors come from there, and the version of Mermaid may be another one. A very new diagram type may be drawn here and not there.
- **In a `.viz` file** a block is drawn by Dyadox but not by GitHub and GitLab. So write it into the page.
- **Formulas stay text.** `$$x^2$$` in a box is shown as it is written.
- **A few colors stay as Mermaid has them**, for example the faces in a user journey and the blue icons in an architecture diagram.

## In the code

| What | Where |
|---|---|
| The element in the page, cleaning, margin, links | [mermaidElement.ts](../../app/src/core/mermaidElement.ts) |
| Calling the library | [mermaidDraw.ts](../../app/src/core/mermaidDraw.ts) |
| Names and placeholders for colors | [mermaidTheme.ts](../../app/src/core/mermaidTheme.ts) |
| Recognizing a block in the page and in the editor | [mermaidBlocks.ts](../../app/src/core/mermaidBlocks.ts) |
| Finding all blocks of a file | `findMermaidBlocks` in the same file |
| Converting a block | `convertMermaid` in [mermaid.ts](../../app/src/core/mermaid.ts) |
| From an error of Mermaid to a place in the text | `mermaidProblem` in [problems.ts](../../app/src/core/problems.ts) |
| The warning of `check` | [checkMermaid.ts](../../app/server/checkMermaid.ts) |
| Tests | [mermaidDraw.test.ts](../../app/tests/mermaidDraw.test.ts) for drawing and editing, [mermaid.test.ts](../../app/tests/mermaid.test.ts) for converting and checking |

What must always hold when you change this code:

- The library is imported only dynamically, in `mermaidElement.ts`. A normal import would load it at every start. [size.test.ts](../../app/tests/size.test.ts) has a limit for the size of the start.
- The version in `package.json` is exact. After an update run `npm run build` and then `npm test -- mermaidDraw`: the test draws the 15 types of the dialog and names every color that does not come from the theme.

<!-- verify: ignore --mermaid-mainBkg, --_mb, Bad.md, Orders.md, flowchrt -->
