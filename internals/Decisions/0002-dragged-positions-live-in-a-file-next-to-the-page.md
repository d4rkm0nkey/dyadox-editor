---
status: proposed
date: 2026-12-05
recovered: 2027-01-01
covers:
  - app/src/core/ops.ts
  - app/src/editors/usePluginEntry.ts
---
# 2. Dragged positions live in a file next to the page

## Context and problem

Dyadox computes the layout of a diagram. Sometimes a person knows better and drags a box. This position has to be stored somewhere, but it is not content: `x: 412` tells a reader nothing, and an agent that writes a diagram cannot guess it.

## Options

**In a file next to it**, `layout.json`, with an entry only for boxes that were placed by hand: dragged, aligned, pasted or created at a certain spot.

You may also ask about:

- **In the text**, as an attribute of the box. The effect would be numbers in every second line of the diagram.
- **No positions at all**, as in Mermaid.

## Decision

Chosen: the file next to it. “The text of the diagram stays short, and the agent never has to guess pixels” (handbook, [Why Dyadox](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/app/fixtures/handbook-en/Why-Dyadox.md)). The page `Orders.md` and the diagram file `Orders.viz` both use `Orders/layout.json`.

At first this was only possible for diagrams in a file of their own. If you dragged a box in a page, you were asked to move the diagram out first. Commit `79cdf35` (2026-12-08) gave pages the same file, so that “dragging works at once”.

## Consequences

- Good, because the diff of a page shows no pixels, and the positions are still in Git. Only the first drag changes the page itself: the diagram gets an `id`, because its positions are stored under it.
- Good, because a diagram that nobody touched has no entry and is laid out fresh when its text changes.
- Bad, because a position belongs to the name of the box. The editor moves the entry along when you rename a box there. If you rename it in the text, the position is lost, and nothing warns about it. A box with a key (`shop = Web shop`) keeps it, because then the key counts.
- Bad, because the other boxes do not make room for a dragged one. See [How a diagram gets its layout](../How-it-works/Layout.md).
- A `<board>` is an exception: moving one element stores the position of all of them.

## More information

For `.viz` files in effect since the first commit (`1f1b80d`, 2026-12-05). Not recorded: why one file per page and not one per diagram.

<!-- verify: ignore Orders/layout.json -->
