---
status: proposed
date: 2026-12-24
recovered: 2027-01-01
covers:
  - app/src/core/store.ts
---
# 12. One unsaved state per file

## Context and problem

The editor saves by itself. At first the store knew only a timer: as long as it ran, a change from outside was ignored. That left three holes, the first two are shown in [How a keystroke reaches the disk](../How-it-works/Saving.md). A save overwrote what an agent had written during those 350 ms. A failed save showed an error once, and then the file looked saved. And a file that could not be read looked empty, so the next keystroke would have replaced it.

## Options

1. **A mark beside the timer:** saving, failed or conflict, and a queue per file. Tried in commit `0b1546e` and replaced about two hours later. The reason is not written down. What is different since then: a text that only waits has the same record, and the record knows the text that the change began with.
2. **One state per file**, from the first keystroke until exactly this text is stored.

You may also ask about: **drafts in the browser's storage**.

## Decision

Chosen: option 2. “Never lose unsaved text: one state per file from the first keystroke until it is stored. […] a change from outside never replaces own text, and without versions nothing is written over a text someone else stored” (commit `94f30c0`).

## Consequences

- Good, because there is one question to ask in every situation: does this file have a record? Only files in live editing have none. There `live.ts` knows what is not confirmed.
- Good, because a random test can check the promise, see [How a keystroke reaches the disk](../How-it-works/Saving.md).
- Bad, because without versions, as with the local server, every save costs a second request: the store reads the file before it writes.
- Bad, because every action that touches files (rename, delete, undo, live editing) has to carry the record along. `store.ts` was the largest file of the core before, and these three commits made it half as long again.

## More information

Commits `0b1546e`, `94f30c0` and `c5959dc`, all on 2026-12-24. Not recorded: why two texts are not merged line by line when they do not touch each other.

<!-- verify: ignore c5959dc -->
