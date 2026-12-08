# Getting started

## The interface

<board height="260">
  <card id="tree" title="① File tree" tone="info">All pages of the docs. A page and its folder of the same name are **one** entry.</card>
  <card id="crumbs" title="② Breadcrumbs">Where you are right now: page → visual → element. <kbd>Esc</kbd> goes back one level.</card>
  <card id="editor" title="③ Editor" tone="success">The page itself. This is where you write, and you see the visuals right in the text.</card>
  <card id="panel" title="④ Panel">On the right: properties, source or the AI assistant.</card>
</board>

*This picture is a board: with **✎ Edit** you can move the cards around freely. How exactly that works is described on [Editing](Editing.md).*

## Three views of a page

In the editor you choose how you see the page (also via the command palette, keyword “mode”):

| Mode | What for |
|---|---|
| **Edit** | Default. Markdown characters like `**` or `#` only show in the line with the cursor. Visuals appear fully drawn. |
| **Read** | The page without editing aids and without a cursor, at the readable width, e.g. for reading aloud or sharing your screen. If the window has room, an outline of the sections stands on the right; a click jumps there. |
| **Text** | The raw Markdown text, exactly as it is in the file, with line numbers. |

The view applies only to the window in which you switch it and stays when you reload. Other windows and projects keep their view. Which view new windows start with is set in the settings under “Default view”.

You set the page width (Readable, Wide, Full) for all pages in the settings; it applies when editing, reading always uses the readable width. The default is “Readable”: the text stands in a column with a comfortable line length, while tables and diagrams may grow wider as far as the window has room. The site built with `dyadox build` uses the same layout.

If a page needs more room, e.g. for a large board, you set its width in the “…” menu at the top right under “Width of this page”, or via the command palette (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>, then “page width”). Dyadox then writes `width: wide` or `width: full` into the front matter. It applies when editing, when reading and on the built site, for everyone who opens the page. “Default” removes the line again. In the “Read” view the choice is locked, because it changes the file.

## Saving

You don't have to do anything. Dyadox saves by itself after a short pause. <kbd>Ctrl</kbd>+<kbd>S</kbd> saves immediately. If someone changes the file outside (Git, VS Code), Dyadox reloads it. If someone deletes the open page outside, Dyadox shows a notice. You can then create it again with your last text.

## Undo

<kbd>Ctrl</kbd>+<kbd>Z</kbd> and <kbd>Ctrl</kbd>+<kbd>Y</kbd> (or ↶ ↷ at the top right) apply to **all** editors and files together. If you moved an element in a diagram and then typed text, the second undo also takes back the move.

## Following links

A link like [Pages](Pages.md) opens with <kbd>Ctrl</kbd> + click, or with <kbd>Ctrl</kbd>+<kbd>Enter</kbd> when the cursor is on it. <kbd>Alt</kbd>+<kbd>←</kbd> goes back.

<card title="Try it" tone="success">
Put the cursor on the link above and press <kbd>Ctrl</kbd>+<kbd>Enter</kbd>. <kbd>Alt</kbd>+<kbd>←</kbd> brings you back here.
</card>
