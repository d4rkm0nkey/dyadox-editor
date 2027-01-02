---
title: How a text becomes a page that knows its place
covers:
  - app/src/core/scan.ts
  - app/src/core/render.ts
---
# How a text becomes a page that knows its place

A small scanner cuts the text of a page into pieces and keeps the exact position of every piece. Each diagram that the editor draws carries its file and its start position. So a click on a drawing leads back to the characters it came from, and an editor can change these characters and nothing else. When the text above changes, the position of an open diagram editor moves along, and a drawing in the page asks where it stands now.

## A click on a drawing has to find its text

Turning Markdown into HTML is a solved problem, and a diagram in a page is only a tag with some text in it. But in Dyadox you click on the drawing and edit it. The editor then needs to know where in the file the text of this drawing begins and ends, to the character. And it needs to know it still, minutes later, after you typed a paragraph above it.

## An HTML parser throws the positions away

You could let Markdown produce HTML and let the browser parse it. The tags end up as elements, and everything works until somebody wants to write. The element knows its content, but not where it stood. Searching the file for the same content fails as soon as the same diagram is there twice. And printing the page from the elements would give you HTML: the Markdown would be gone.

So Dyadox reads the page itself, with a scanner of a few hundred lines. The comment at the top of [scan.ts](../../app/src/core/scan.ts) says why: “Deliberately without a full HTML parser: positions must stay exact, so that editors can write back minimal changes.”

## The scanner cuts, the positions stay

`segment` goes through the text line by line and returns pieces: Markdown, HTML, component, style, script. It decides with few rules. A tag at the start of a line, with at most three spaces before it, begins a component. Code blocks are skipped, also those with [Mermaid](Mermaid.md), which the Markdown library finds later. Everything between is Markdown and goes to a normal Markdown library.

In this small page the scanner finds a component that begins at character 31. This is how that number gets from the file to the finished element:

![Every piece of the page keeps its position, and the element carries it](Text-to-page/positions.viz)

`render.ts` turns the component into a custom element. The element reads its content and asks its diagram type to draw it. The drawing lives in a shadow root, which is an area of the page with its own styles. So the rules that somebody wrote for the boxes of a diagram type do not change the page or the editor around it.

## Each change makes the old positions wrong

The number in the element is right for the text it was drawn from. After the next keystroke above it, it is wrong. Two places keep a diagram longer than that, and a third one does not need to.

**An open editor** has a `RangeRef`, a range that the store keeps up to date. With the page from above, the diagram starts at 31 and ends at 117. Now somebody adds “through the shop” in the line above:

```text
before               31–117
after typing above   48–134    the text at 48 is still "<flow>"
```

The store does this mainly in `commit` and, in live editing, in `applyRemote`. It walks over the changed parts from the last to the first and shifts each range behind them. A change that starts before a range and reaches into it or beyond it makes the range invalid. Undo and redo then close the editor that uses it (`validateStack` in [nav.ts](../../app/src/ui/nav.ts)).

A change that starts exactly at the first character of a range does not. So a range can be valid although its tag is gone. Before you use one, look whether there is still a tag.

If another program changes the file on the disk, there is no change to follow, only a new text, and all ranges of the file become invalid. The diagram editor does not look at this mark yet and goes on with the old numbers. If the text above the diagram has changed, there is no tag at this place any more: the text pane goes empty, and what you type there is not written ([Known limits](../Limits.md#you-can-lose-text)).

**A drawing in the page editor** stays on the screen while you type above it. When you click “Edit”, it asks CodeMirror where it stands now (`posAtDOM`) instead of using its old number.

**A drawing in a preview**, the picture above the text in the editor for a `.viz` file, is drawn again shortly after every change, so its number is right most of the time. To be safe, `editRaw` in [render.ts](../../app/src/core/render.ts) reads the tag at this place again before it writes. If there is none, it writes nothing.

## Nested, unclosed and quoted components

**A component inside a component.** In a card there is Markdown again, and in it perhaps a diagram. The content of the card is usually indented, and the indentation must go before Markdown reads it, otherwise it would become a code block. But then every position is off by the removed spaces. So `dedentMap` returns two things: the text without the indentation and a function that turns a position in it into the one in the file. So the inner diagram gets the right number.

**A diagram file that contains itself.** A `.viz` file can be embedded in a page, and it can embed others. The depth is passed on, and after a fixed number of levels Dyadox shows a hint instead of an endless loop.

**Lines that look like a component.** `<flow>` in a code example must stay text. Outside of components the scanner knows code blocks. When it looks for the end of a component it does not: a `</card>` in a code example ends the card. In HTML blocks such as `<div>` it does not know them either. For `dyadox check` the function `maskCode` goes one step further: it overwrites code with spaces of the same length. All positions behind it stay right, and a line number in a message is the real one. See [How a pipeline finds a broken diagram](Checking.md).

**A tag that is never closed.** The scanner takes the rest of the page as its content, and the check reports the missing tag once. Only `<code-file>` and tags that end with `/>` need no closing tag.

## Limits

- In Markdown the scanner sees lines. A component in the middle of a sentence or indented by four spaces is not recognized. Inside an HTML block such as `<div>` it is found anywhere.
- **A diagram in a card in indented columns gets a wrong position.** Here only the inner indentation is added back (`renderFragment`), so its number is too small, and it cannot be edited in a preview. Without indentation in the columns it works.
- Markdown ends an HTML block at an empty line, Dyadox at the closing tag. The page editor therefore needs its own extension to see the same blocks as the scanner, [htmlBlocks.ts](../../app/src/editors/htmlBlocks.ts). Both must be changed together.

## In the code

| What | Where |
|---|---|
| Cutting the page | `segment`, `findElements` in [scan.ts](../../app/src/core/scan.ts) |
| From piece to element | `pluginMarkup`, `mount` in [render.ts](../../app/src/core/render.ts) |
| Positions inside a component | `dedentMap` |
| Ranges that follow the text | `RangeRef`, `trackRange`, `mapRanges` in [store.ts](../../app/src/core/store.ts) |
| Writing back | `replaceRange` in the store |

What must always hold when you change this code:

- If you remove characters before parsing, return a map for the positions, or replace them with the same number of spaces.
- The scanner does not use the browser, because it also runs in the command line.
- A position is valid for one text. If you keep it longer, use a `RangeRef` and look at `valid`, or read the tag again.

Why the text is the only source at all: [decision 1](../Decisions/0001-text-is-the-only-source-visual-tools-write-edits.md).
