---
status: proposed
date: 2026-12-05
recovered: 2027-01-01
covers:
  - app/src/plugins/graph/edit.ts
  - app/src/core/scan.ts
---
# 1. Text is the only source, visual tools write edits

## Context and problem

A diagram from a drawing program is a picture or a file that only this program can read. Nobody can comment on a line of it in a pull request, and an AI agent cannot change it. But people do want to drag boxes with the mouse. So two ways of working have to meet in one file: text and mouse.

## Options

**Keep only the text.** Every visual tool computes a small change in the text, and the picture is drawn again from the result.

You may also ask about: **keep a model** of boxes and lines, edit that, and print it as text when saving, as most visual editors do. What that does to a file is shown in [How a click becomes one changed line](../How-it-works/Editing-diagrams.md#a-saved-model-would-rewrite-your-file).

## Decision

Chosen: only the text. The [README](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/README.md#principles) states it as a principle: “Text is the source. The interface is only a second view and writes minimal changes to the text.” No editor prints a whole diagram. Only the conversion from and to Mermaid does. [edit.ts](../../app/src/plugins/graph/edit.ts) contains one function per action, which takes the text and returns the new text.

## Consequences

- Good, because a diff shows what a person meant: one new connection is one new line. See [How a click becomes one changed line](../How-it-works/Editing-diagrams.md).
- Good, because nobody needs a special way in. The AI, the command line and somebody in Vim change the same text as the mouse.
- Good, because undo and live editing work for every view without special code: both only need changes of text. How well two changes merge depends on [how small they are](../How-it-works/Live-editing.md#limits).
- Bad, because each kind of editor needs its own text functions, for example in `graph/edit.ts`, `timeline/model.ts`, `grid/model.ts` and `mdTable.ts`.
- Bad, because every open tool must know where its text is, even while somebody types above it. This is what [How a text becomes a page that knows its place](../How-it-works/Text-to-page.md) is about.

## More information

In effect since the first commit (`1f1b80d`, 2026-12-05).
