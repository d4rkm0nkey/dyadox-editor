---
status: proposed
date: 2026-12-16
recovered: 2027-01-01
covers:
  - app/src/core/backend.ts
  - app/src/lib.ts
---
# 9. The editor is a library behind a Backend interface

## Context and problem

The editor was written for one server, the local one. Then a second server wanted to use it. Commit `7401180` (2026-12-15) solved this inside the editor: it mapped the local paths onto the other server's paths, sent its headers and handled its version conflicts. So the editor knew two servers by name, and a third one would have meant a third set of exceptions in the same place.

## Options

1. **Server paths in the editor.** In effect for one night.
2. **An interface.** The editor asks a `Backend` for files and texts and does not know where they come from. The page that embeds it brings the implementation.

You may also ask about: **an iframe with messages**.

## Decision

Chosen: option 2. Since commit `0ae4bd7` the editor is a library: `mountEditor(el, options)` runs it against a pluggable backend. “Such a backend lives with that page, not in this repo: the editor knows no particular server” ([backend.ts](../../app/src/core/backend.ts)).

## Consequences

- Good, because the desktop app, written eight days later, gets its files through another `Backend`. It reads and writes in Rust and has no server at all. Only a few options had to be added to the interface for it.
- Good, because tests run the store against a backend in memory that is slow or fails when they want it to. See [How a keystroke reaches the disk](../How-it-works/Saving.md).
- Bad, because the store must be right for every combination: with and without versions, with and without live editing, with and without renaming in one step.
- Bad, because the interface is a promise to others. Every change that an embedding page has to follow raises the number `EDITOR_API`.
- Bad, because the store is one per page, so there is only one editor per page at a time.

## More information

The reason for the turn within one night is not written down, only the new principle.
