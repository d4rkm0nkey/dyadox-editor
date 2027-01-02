---
status: superseded
date: 2026-12-05
recovered: 2027-01-01
---
# 4. Mermaid is converted, never drawn

This was in effect until version 0.3.0. Today Dyadox draws Mermaid blocks with Mermaid itself: [decision 13](0013-draw-mermaid-with-mermaid-itself.md).

## Context and problem

Mermaid is what most developers know. GitHub and GitLab draw it, and AI agents write it without being asked. So Mermaid blocks will turn up in docs, and Dyadox has to do something with them.

## Options

1. **Ship Mermaid** and draw the blocks with it. Rejected before the first commit. The reasons are not in this repo.
2. **Read the syntax and turn it into a Dyadox diagram type**, in the preview and, on request, in the file.

## Decision

Chosen: option 2. “Mermaid blocks are read with our own parser and turned into the shorthand of a Dyadox diagram type, so that they follow the theme and the checks” (comment in `mermaid.ts` at that time).

## Consequences

- Good, because there is one way to draw. Even the preview of a Mermaid block has the theme of the docs. Once it is converted in the file, you can edit it with the mouse, and a typo is an error with a line number.
- Good, because the large Mermaid library is not loaded.
- Bad, because there is a parser to maintain, and it knows only flowcharts, sequence diagrams, pie and xy charts. Everything else stays a code block.
- Bad, because GitHub and GitLab show a Dyadox diagram only as text. For readers there, `dyadox convert --to mermaid` goes the other way, for diagrams with boxes and arrows and for sequences.

## When to reconsider

If GitLab or GitHub could draw other formats, or if a Mermaid type is often needed that has no counterpart in Dyadox.

## More information

In effect from the first commit (`1f1b80d`, 2026-12-05) until `1d8074a` (2027-01-02). The export to Mermaid came with `7635059` (2026-12-08).
