---
status: accepted
date: 2027-01-02
supersedes: 0004-mermaid-is-converted-never-drawn.md
covers:
  - app/src/core/mermaidDraw.ts
  - app/src/core/mermaidTheme.ts
---
# 13. Draw Mermaid with Mermaid itself

## Context and problem

Mermaid is so widely used that most developers know it, and GitHub and GitLab show it directly as a picture. Of a Dyadox diagram they show only the text. So whoever reads the docs there, without Dyadox, sees no diagrams.

Until now Dyadox did not draw Mermaid. It turned a few types into its own diagrams and advised against Mermaid in `dyadox check` ([decision 4](0004-mermaid-is-converted-never-drawn.md)). So a team had to choose: diagrams that work in Dyadox, or diagrams that work on GitHub.

## Options

1. **Keep converting.** One way to draw, but a page with Mermaid is then a page with warnings, and types without a counterpart stay text.
2. **Draw Mermaid blocks with the Mermaid library**, next to our own diagram types.

You may also ask about: **Mermaid instead of our own types**. Editing with the mouse, the steps and the checks of names and links all work on our own shorthand.

## Decision

Chosen: option 2. “Mermaid becomes a second notation next to them: for pages that people also read there” (commit `1d8074a`). The same block is drawn by GitHub, GitLab and Dyadox, here in the colors of the docs.

## Consequences

- Good, because one page can be read in all three places, and all diagram types of Mermaid work.
- Good, because existing docs with Mermaid need no change. `dyadox check` only reports a block that Mermaid cannot read.
- Bad, because there are two notations, and each author has to choose. The rule stands in `AGENTS.md` and in the dialog for new diagrams: Mermaid for pages that people also read on GitHub or GitLab, otherwise a Dyadox type.
- Bad, because a Mermaid block can do less: no mouse, no steps, and `check` does not look at names and links in it.
- Bad, because the npm package grows from about 6 to about 10 MB. The editor does not start slower: the library is loaded with the first block.
- Bad, because the colors depend on names inside Mermaid. The version is therefore exact, and a test reports colors that do not come from the theme.

## When to reconsider

If GitHub and GitLab could draw other formats, or if Mermaid gives up the names for its colors.

## More information

In effect since version 0.3.0. How it works: [How a Mermaid block gets the colors of your docs](../How-it-works/Mermaid.md). Converting is still there for everybody who wants a Dyadox diagram.
