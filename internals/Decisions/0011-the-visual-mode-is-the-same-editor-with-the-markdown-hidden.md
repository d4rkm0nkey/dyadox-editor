---
status: proposed
date: 2026-12-21
recovered: 2027-01-01
covers:
  - app/src/editors/visual.ts
  - app/src/editors/hiddenSyntax.ts
---
# 11. The visual mode is the same editor with the Markdown hidden

## Context and problem

The page editor shows a page nearly as it will look, but on the line with the cursor you see the Markdown. `**` and `[](…)` appear and disappear while you move. The visual mode is “for people who write as in Word” and never want to see them ([visual.ts](../../app/src/editors/visual.ts)).

## Options

**The same CodeMirror on the same text**, with all Markdown hidden and the cursor taught not to get stuck in what is hidden.

You may also ask about: **a rich text editor** such as ProseMirror or TipTap with a document model of its own. Why that changes lines that were not touched is shown in [How the page editor hides Markdown](../How-it-works/Page-editor.md#a-document-model-changes-what-nobody-touched).

## Decision

Chosen: the same CodeMirror. “It is the same CodeMirror on the same file; what is saved is the same Markdown, and two people in different modes edit one page together, because both make the same text changes” ([visual.ts](../../app/src/editors/visual.ts)).

## Consequences

- Good, because nothing is converted when a page is opened or saved, so the editor changes nothing that nobody touched. There are two exceptions. After you edited the source of a table, its columns are lined up. And the local server saves Windows line endings as Unix ones ([Known limits](../Limits.md#undo-and-line-endings)). This follows from [decision 1](0001-text-is-the-only-source-visual-tools-write-edits.md).
- Good, because both modes draw diagrams and tables with the same code, and live editing and undo see only changes of text.
- Bad, because everything a document model gives for free has to be written: what an arrow key skips, what Backspace removes at the start of a heading, how Enter continues bold text, where the cursors of other people are shown. See [How the page editor hides Markdown](../How-it-works/Page-editor.md).
- Bad, because drawing and cursor must agree on what is hidden. This is why there is one list for both, in `hiddenSyntax.ts`.

## When to reconsider

If the visual mode needs things that Markdown cannot express, such as comments on a selection or merged table cells.

## More information

Commits `78bc0f1` (first step) and `105c4c9` (toolbar and links).
