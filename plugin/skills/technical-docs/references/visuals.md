# Visuals that explain

1. [What a visual is for](#what-a-visual-is-for)
2. [Where will the page be read?](#where-will-the-page-be-read)
3. [Which form for which question](#which-form-for-which-question)
4. [Rules](#rules)
5. [What Dyadox can do beyond boxes and arrows](#what-dyadox-can-do-beyond-boxes-and-arrows)
6. [Worked examples as own HTML](#worked-examples-as-own-html)
7. [Look at every one](#look-at-every-one)

## What a visual is for

A visual earns its place if it shows something that text says badly: order, simultaneity, structure, a change, a comparison. Test: cover it up. If the reader loses nothing, delete it. If you cannot say in one sentence what it shows, it shows nothing. “The components of the system” is no such sentence, “The phone asks, the server decides which blocks are missing” is one.

Most pages need one central visual and perhaps one or two small ones. The deep dives need the best of them.

## Where will the page be read?

Decide this before the first diagram, for the whole docs, and write it into the plan. GitHub, GitLab and most Markdown viewers draw a ` ```mermaid ` block. Of a Dyadox diagram they show only the text, run together into one paragraph, and of an embedded `.viz` file a broken image with a link.

| The readers | Notation |
|---|---|
| open the docs in Dyadox or on a site made by `dyadox build` | Dyadox types and `.viz` files: editing with the mouse, steps, links in boxes, a check of names and links |
| look at them on GitHub or GitLab, too | Mermaid for everything it has a type for |
| do both, and a few pages are the entrance (README, architecture) | Mermaid on these pages, Dyadox types in the deep dives; say on the start page how to open the docs in Dyadox |

If you cannot tell, ask once. A public repo, or a README that links to the docs, speaks for the second or third row. Existing Mermaid blocks stay as they are unless the user wants something else.

Mermaid blocks need Dyadox 0.3.0 or later (`dyadox --version`): older versions advise against them or do not draw them. And the `AGENTS.md` of the docs has the last word.

What is different in a Mermaid block:

- `flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `erDiagram`, `classDiagram` cover most questions below. Worked examples, `<file-tree>`, `<decisions>` and two variants in one picture have no counterpart: use a table or a code block, or a Dyadox type and say so.
- No `style`, no `classDef`, no theme: then it takes the colors of the docs here and those of the platform there, in light and dark.
- `dyadox check` asks only whether Mermaid can read the block. The same name for the same thing, and links in `click` lines, you have to check yourself.
- It stands in the page, not in a `.viz` file.

## Which form for which question

The forms are Dyadox types. For Mermaid take the type with the same purpose.

| Question | Form |
|---|---|
| Who uses the system, what is around it? | `<c4-context>` |
| Which running parts are there, how do they talk? | `<c4-container>`; where they run: `<deployment>` |
| How is one part built inside? | `<c4-component>` |
| Who calls whom in which order, what happens at the same time? | `<sequence numbered="yes">` with `alt`, `par`, sections |
| How does one step decide about the next? | `<flow>` |
| Which states does a thing have, what leads out of each? | `<states>`; best for anything with a lifecycle: files, connections, jobs |
| How is the data related? | `<erd>` for tables, `<classes>` for types |
| Which condition leads to which result? | `<decisions>`, it finds gaps and contradictions itself |
| Who publishes what, who listens? | `<messaging>` |
| Where is what in the repo? | `<file-tree>` with a note behind each folder; mark empty looking folders with `[folder]` |
| What becomes of the data step by step? | own HTML, see [below](#worked-examples-as-own-html) |
| How is this line, file name or message built? | own HTML, “anatomy” |
| Two solutions, before and after, normal and error case? | a graph with `variant:`, or `<columns>` with one side each |
| How much, how often? | `<bars>`, only with numbers you measured, and say how |

Choose by the question, not for variety. If the same form appears on every page, though, check whether you asked the right questions.

## Rules

- **Say what to see.** The sentence before the visual makes the statement; the visual is the proof. “No arrow leads from *Interrupted* back to *New*, so no block is sent twice:”
- **One statement per visual.** Leave out everything that does not serve it, even if it exists in the code. A simplified picture is fine if the text says what is missing.
- **Small:** up to about 12 elements. More means two visuals, or one that leads to the next level.
- **Real names:** elements are called what they are called in the code or in the vocabulary. “Service A” and “Handler” help nobody.
- **Every arrow has a label** that says what goes across: `PUT block 212`, not `uses`.
- **Show the error path** where it is the interesting one.
- **Same element, same name, same kind and description** on all pages. `dyadox check` warns if not. Describe an element once; elsewhere only name it.
- **No colors and no positions in the shorthand.** Meaning comes from the kind in brackets. If the automatic layout is unclear, change the order of the lines, the `direction` or the grouping.
- Small diagrams stand in the page, larger ones in `Page/name.viz`, embedded with `![What it shows](Page/name.viz)`.

## What Dyadox can do beyond boxes and arrows

Use these where they help the explanation. Together they are what sets such docs apart from a wiki.

- **Drill-down:** `[Uploader](How-it-works/Uploading.md): Kotlin · sends blocks` makes the name in the box a link. Link the overview diagrams to the pages that explain each part: then the picture is the table of contents. This works in the types with boxes and arrows, not in `<sequence>`: there it silently becomes one more participant.
- **Step by step:** sequences, flows and diagrams with numbered steps get a player that highlights one step at a time. Write the sequence so that each message is one step of the story, and number the text the same way.
- **Variants:** lines after `variant: <name>` say only what is different from the base (`- Name` removes something). Good for “without locking / with locking” or “normal / connection lost”: the reader switches and sees the difference in the same place.
- **Free tags:** elements with a tag that is no kind of the type (`[browser]`, `[trusted]`) get a filter above the diagram. Good for showing a cross-cutting property in one picture.
- **Side by side:** `<columns>` with `<column>` puts source and result, or text and diagram, next to each other. A diagram in half a column needs to be narrow: `direction="tb"` or very few elements.
- **Live code:** `<code-file>` next to the diagram of the same mechanism.

## Worked examples as own HTML

The strongest visual in a deep dive is often the data itself on its way through the mechanism. No diagram type does that, but a few lines of HTML do. Two patterns to copy from this skill:

- `assets/visuals/steps.viz`: the same data in two to four states side by side, with what changed marked. For parsers, merges, transformations, protocols, algorithms.
- `assets/visuals/anatomy.viz`: one line, file name or message, taken apart with a label under each part.

Rules for own HTML:

- Put it into a `.viz` file in the folder of the page. Its CSS then stays in it.
- Colors, radii and fonts only from the theme: `--doc-text`, `--doc-muted`, `--doc-bg`, `--doc-surface`, `--doc-border`, `--doc-primary`, `--doc-system`, `--doc-success`, `--doc-warning`, `--doc-danger`, `--doc-radius`, `--doc-radius-s`, `--doc-space-s/m/l`, `--doc-font-mono`. Tints with `color-mix(in srgb, var(--doc-warning) 24%, transparent)`. Then it also works in dark mode.
- Code in it with `font-variant-ligatures: none`, otherwise `->` turns into an arrow. Write `<`, `>` and `&` of the data as entities.
- It has to work at 360 px width: `grid` with `auto-fit`, or `flex-wrap`.
- Give a purely visual block `role="img"` and an `aria-label` that says what it shows.
- **No JavaScript unless trying something out is the point.** Scripts only run after the reader trusts the folder, and never in the built site. If you use one, the HTML without it must already show a complete, meaningful state.
- Real data from a real run.

## Look at every one

`dyadox render <file>` draws a page or a `.viz` file as an image and names overlaps, cut-off text and weak contrast. Open the image and look, in light and with `--theme dark`. The findings do not tell you whether it is understandable. Ask yourself:

- Is the statement visible within five seconds? What is the first thing the eye lands on, and is that the important thing?
- Do lines cross without need, does an arrow run backwards through everything? Then reorder or split it.
- Is it much taller than a screen? Use `direction="lr"` for chains of up to about five elements, `tb` for wide fans.
- Is there text that is cut off, or longer than the box needs? Move it into the page.

| Finding | Usually helps |
|---|---|
| too wide | `direction="tb"`, shorter labels, fewer elements in a row |
| labels overlap | shorter labels; details into the text |
| a tangle around one element | that element is in everything: leave it out and say so in the text |
| groups torn apart | connections between elements of two groups: reverse the order of the groups |

Some things go wrong without any finding, so only the image shows them (seen in Dyadox 0.1.1):

- A connection to a **group** is not drawn. Connect an element inside it.
- A **name that is written differently** once is one more box.
- In the reading view `->` and `!=` in code appear as one sign, because the font has ligatures. On pages where the exact characters matter, show them in a code block of a `.viz` with `font-variant-ligatures: none`.
- In a `<sequence>` the top of `[db]` runs through a name without description, and more than five participants get wider than the page.
- Links to Markdown files outside the docs folder are fine for `dyadox check`, but the app shows them as missing. Use the address in the repo host.
