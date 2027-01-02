---
status: proposed
date: 2026-12-07
recovered: 2027-01-01
covers:
  - app/src/plugins/graph/draw.ts
  - app/src/plugins/graph/route.ts
---
# 8. Keep ELK's routes, draw our own only where ELK cannot know

## Context and problem

The layout engine ELK returns positions for boxes and a route for every line. Dyadox needs its own routes as well: if you drag a box, ELK's route leads to the place where the box was. So there are two routers, and a rule has to say when which one is used.

At first our own route won whenever it had fewer bends, because ELK made detours at the borders of groups. But our own router only knew boxes, not the other lines, and so it laid two arrows from the same box on top of each other. You could not see where each of them went.

## Options

1. **The route with fewer bends.** In effect until commit `177af7f`.
2. **Always our own router.** Then it would have to keep lines apart for a whole diagram, which ELK can do already.
3. **ELK's route, except where ELK cannot know better:** a dragged box at one end, a layout for which ELK gives no usable routes (swimlanes, trees), or a line that would run through the loop of a box.

## Decision

Chosen: option 3. “ELK keeps lines apart, the own router only avoids boxes. The own router stays for pinned or dragged elements, swimlanes and the tree layout” (commit `177af7f`).

## Consequences

- Good, because lines of a normal diagram that nobody touched do not hide each other. [backEdge.test.ts](../../app/tests/backEdge.test.ts) keeps the case that started this.
- Bad, because dragging one box changes the style of its lines: they are drawn by the other router from then on.
- Bad, because two routers have to be understood and tested. Minutes after this decision, commit `7783f5b` added a third step for both: it moves lines apart that still lie on each other (`separateRoutes`).

## When to reconsider

If ELK can route lines around fixed boxes without moving the others. Then the second router is needed only for layouts ELK does not compute.

## More information

How both work together: [How a diagram gets its layout](../How-it-works/Layout.md). Not recorded: why ELK was chosen in the first place.
