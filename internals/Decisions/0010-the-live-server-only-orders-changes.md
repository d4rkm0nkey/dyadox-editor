---
status: proposed
date: 2026-12-21
recovered: 2027-01-01
covers:
  - app/src/core/live.ts
---
# 10. The live server only orders changes

## Context and problem

Since the editor can be embedded, several people can have the same page open. Until then, on a server with versions, a save carried the version it was based on, and the second one to save had to choose between the two texts. For two people who write at the same time this question would come all the time.

## Options

1. **Ask on conflict**, as before. Still the rule where no live server exists.
2. **Ordered steps:** the server gives every change a number, the browsers adapt their own changes to it.

You may also ask about: **a shared data type such as Yjs (CRDT)**. The effect would be a second form of the text besides the file, which the server must understand to show, search or export the page.

## Decision

Chosen: option 2. “The server decides the order and never transforms; the browser rebases its own unconfirmed changes, as every other browser does” ([live.ts](../../app/src/core/live.ts)). The difficult part is done by `@codemirror/collab`, which belongs to the editor component that is used anyway.

## Consequences

- Good, because the server stays simple: compare a number, apply the step to the text, keep it, send it to everybody. It never has to transform a step.
- Good, because the text stays the only form of the page, see [decision 1](0001-text-is-the-only-source-visual-tools-write-edits.md).
- Good, because undo had to change from whole texts to changes, and now takes back only your own.
- Bad, because nothing is confirmed without a connection. Changes wait in the open window, and closing it loses them. The browser asks before.
- Bad, because it only works well for small changes. The diagram editor sends the whole content of a tag, so two people in the same diagram disturb each other.
- Bad, because text is merged, not meaning. Two people who change the same line of a diagram can produce a line that is no valid shorthand.

## When to reconsider

If working offline for hours becomes important. If the server no longer has the steps in between, all changes of the others arrive as one large change, and the merge becomes coarse. A shared data type can do that better.

## More information

How it works: [How two people type in the same line](../How-it-works/Live-editing.md). Commit `84a1767`.
