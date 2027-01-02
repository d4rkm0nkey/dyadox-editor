---
title: How a diagram gets its layout
covers:
  - app/src/plugins/graph/draw.ts
  - app/src/plugins/graph/elk.ts
  - app/src/plugins/graph/route.ts
---
# How a diagram gets its layout

Dyadox lays out every diagram as if no box had ever been moved. After that it puts the dragged boxes at their saved places and draws new lines for exactly these boxes. So a diagram without dragged boxes is laid out again with every change of its text, and a moved box stays where you put it.

## The program and you both decide

The text of a diagram contains no positions, because nobody wants to write them and no agent can guess them. So a program computes the layout. But sometimes you know better: the database belongs on the right, because it does in every other picture.

## Saving the whole layout makes it old

Suppose the first drag saved the position of every box. Then nothing would move by itself any more, until you add a box in the text. It has no position, lands on top of another one, and from now on every change needs a person who tidies up. An agent that adds a service to the diagram cannot do that.

The other extreme is no dragging at all, as in Mermaid. Then the database stands on the left, because the program decided so.

## First the program, then you

Both diagrams below have the same text. In the right one *Queue* was dragged, and its position is in [Layout/layout.json](Layout/layout.json). They are drawn by the code this page describes, so you see its real result:

<columns>
  <card title="Nobody touched it">
    <c4-container id="automatic" legend="no">
      Web [web] -> API: loads
      API --> Queue: order.created
      Queue --> Worker [job]: picks up
      Worker -> API: reports back
    </c4-container>
  </card>
  <card title="Queue was dragged">
    <c4-container id="dragged" legend="no">
      Web [web] -> API: loads
      API --> Queue: order.created
      Queue --> Worker [job]: picks up
      Worker -> API: reports back
    </c4-container>
  </card>
</columns>

Four things are worth comparing:

1. *Worker* did not move up, although there is now a gap. The program does not know that you moved *Queue*.
2. The two lines at *Queue* are new. Their old route ended where the box used to be.
3. The line “reports back” is exactly the same in both, because neither of its ends was moved. Only its label has made room.
4. The new lines cross it. The program that draws them avoids boxes, but it does not see other lines.

## The way from text to picture

`drawGraph` in [draw.ts](../../app/src/plugins/graph/draw.ts) does this in a fixed order. You come in at step 4, after the layout is finished:

1. **Measure the boxes.** They are real HTML with the styles of the diagram type, so only the browser knows how large they are. They are drawn invisibly and measured, not estimated.
2. **Let ELK compute the layout.** ELK is a library for layouts. It sorts the boxes into layers and finds ways for the lines, so that they do not run over each other. It gets the boxes in the order of the text: what you write first stands at the top or on the left. ELK is large, so it is loaded only with the first diagram that needs it. It runs in a web worker, so the editor does not freeze.
3. **Read the result:** a position for each box and a route for each line.
4. **Apply your positions** from `layout.json`. They replace the numbers from ELK.
5. **Draw new routes** for the lines with a moved end. `orthoRoute` in [route.ts](../../app/src/plugins/graph/route.ts) tries a few ways: straight, one corner, two corners. It avoids boxes if it can, and prefers few corners and a short way. It is fast enough to run again with every movement of the mouse. Why there are two routers is [decision 8](../Decisions/0008-keep-elks-routes-draw-our-own-only-where-elk-cannot-know.md).
6. **Move lines apart** where two different ones lie on top of each other. Lines that share one end stay together as a fork.
7. **Place the labels**, each on its own line, where they cover as little as possible.

## Loops, long flows and late answers

**Loops.** In the example *Worker* reports back to *API*. A layout in layers needs one direction, so one connection must be turned around for the calculation. Which one? ELK's own rule looked at the number of connections and sometimes turned the wrong one, and then the picture began in the middle. Now Dyadox reads the connections in the order of the text, and the one that returns to a box it has come through is turned around. In the example it comes from *API* over *Queue* to *Worker*, so it is *Worker -> API*.

**The picture must not jump when you drag to the left.** Every diagram is shifted so that it starts with a margin of 16 pixels. If you drag a box beyond the left edge, the shift changes. If the shifted numbers were saved, the next drag would mean something else. So the shift is taken out again before saving. This is why the numbers in `layout.json` are not exactly those on the screen.

**A new drawing overtakes an old one.** ELK answers later. If you type fast, the answer for the older text can arrive after the newer drawing has started. Each diagram counts its drawings, and a drawing that is no longer the newest one removes itself.

**A wide flow.** A process with twelve steps from left to right does not fit the page, even when it is shrunk. If it is wider than 1200 pixels, it is laid out again in several rows. Up to four attempts are made, and a break in the middle of a branch is not accepted.

**A group with a moved box.** ELK's frame no longer fits, so the frame is computed again around the boxes that belong to the group.

**The positions change, but not the text.** Each view that draws a diagram listens to two files, the page and its `layout.json` (`subscribe` in the store). So undo of a drag, or a `git pull` that changes a `layout.json`, draws the diagram again. If the pull brings the first `layout.json` of the page that is open, you see it only after you open the page again.

**Diagrams that do not use ELK.** A mind map is laid out by our own code only ([tree.ts](../../app/src/plugins/graph/tree.ts)), and your positions are applied afterwards as usual. In a swimlane ELK gives the order along the flow, and [lanes.ts](../../app/src/plugins/graph/lanes.ts) puts each box into its lane.

## Limits

- **In swimlanes saved positions have no effect.** The lane comes from the text. If you drag a box into another lane, its line in the text moves. If you drop it in the same lane, it goes back.
- **Nobody makes room.** If you drop a box on another one, they overlap. `dyadox render` reports overlaps. Why ELK does not get the dragged boxes as fixed points is not recorded.
- **Automatic boxes can move towards yours.** If the text grows, ELK lays out everything again and does not know that a dragged box is in the way.
- **A position belongs to a name.** If you rename a box in the text, its entry in `layout.json` is ignored and stays there until you use “Unpin all”. A box with a key (`db = Name`) keeps its position, and so does a box that you rename in the diagram editor.
- **The same text can look different after an update.** A new version of ELK may decide differently. The [frozen format](../Decisions/0005-format-1-is-frozen-and-guarded-by-a-test.md) protects the meaning, not the picture.

## In the code

| What | Where |
|---|---|
| The whole order | `drawGraph` in [draw.ts](../../app/src/plugins/graph/draw.ts) |
| Options for ELK, rows, loops | [elk.ts](../../app/src/plugins/graph/elk.ts) |
| Own routes, moving apart, labels | `orthoRoute`, `separateRoutes`, `placeLabels` in [route.ts](../../app/src/plugins/graph/route.ts) |
| Reading and writing positions | `readLayout`, `writeLayout` in [store.ts](../../app/src/core/store.ts) |
| Tests | [layout.test.ts](../../app/tests/layout.test.ts) with the real ELK, [route.test.ts](../../app/tests/route.test.ts) for geometry |

What must always hold when you change this code:

- Saved positions are always without the shift. When you drag, `stored` in `drawGraph` takes it out. The diagram editor does the same for arrow keys, aligning and pasting (`shownPos`).
- After the last `await`, before the old drawing is replaced, check whether this drawing is still the newest one.
- A line uses ELK's route unless one of its ends was moved, ELK has no route for it, or it would run through the loop of a box that is connected to itself. Do not let our own router win because a single picture looks better: it does not see the other lines.

After a change look at real pages: `dyadox render <file>` draws one as an image and reports overlaps, clipped text, weak contrast and diagrams that are too wide.
