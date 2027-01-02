---
title: One undo for all files
covers:
  - app/src/core/store.ts
---
# One undo for all files

Dyadox has one history for everything you do, not one for each file or each editor. A step in it is not an old text, it is the change that takes you back. So when you edit together with others, undo takes back your change and leaves theirs.

## An action is often more than one file

You drag a box: the page gets an `id` for the diagram, and the position goes into `layout.json`. You replace a word in all pages: twenty files change. For you, each of these is one action. If every editor had its own history, as CodeMirror normally does, one undo would take back a part of it and leave the rest.

So the editors have no history of their own. Ctrl+Z in a page, in a diagram and `u` in Vim mode run the same command, `app.undo`, and the store decides what the last step was. Ordinary text fields are the exception, for example in a dialog, beside a diagram or in the search: there the undo of the browser stays.

## What belongs to one step

`record` in [store.ts](../../app/src/core/store.ts) decides it for each change:

| Change | Step |
|---|---|
| everything that happens while a `transact(…)` runs, such as replace in all pages | one step, however many files |
| less than 120 ms after the last change (not after a `transact`) | the same step, for example an `id` and the position that needs it |
| from the same editor in the same file, with pauses under 0.9 seconds | the same step, but a new one after five seconds |
| everything else | a new step |

The history keeps about the last 500 steps, in memory only. When you load the window again, it is empty.

## Two files, one way back

*A* and *B* are two pages. This is a run of the store, called as the editors call it. In the last two rows a page has moved, and undo still finds the older changes:

| What happens | A | B |
|---|---|---|
| You type “Local” in A | `Local` | |
| One second later you type “only” in A | `Localonly` | |
| You type “hint” in B | `Localonly` | `hint` |
| Undo | `Localonly` | |
| Undo | `Local` | |
| Redo | `Localonly` | |
| You move B into another folder | `Localonly` | its link to A is corrected |
| Undo | `Local` | keeps its new place and the corrected link |

So undo can change a page that you are not looking at. If it takes away the diagram whose editor is open, the editor closes (`validateStack` in [nav.ts](../../app/src/ui/nav.ts)).

## Other people's changes stay

In [live editing](Live-editing.md) somebody else can write in the same page between your change and your undo. This run has one page and two people:

| What happens | The page |
|---|---|
| Before | `The port is 5180.` |
| You add a sentence | `The port is 5180. It is local.` |
| Cem adds a heading above | `# Ports`<br>`The port is 5180. It is local.` |
| You undo | `# Ports`<br>`The port is 5180.` |

An old text would have removed the heading too. A change does not, but it has to be moved: your sentence began at character 17, and after the heading it begins at 25. So each change of somebody else is moved through the whole history, from the newest step to the oldest (`rebaseHistory`). It is the same calculation with which live editing moves changes that are not confirmed yet.

## When the history is cleared

Some things cannot be expressed as a change, and then it is safer to forget than to undo the wrong thing:

- **Another program changed a file on the disk**, and you had nothing unsaved in it. The editor gets a new text and no change. The history of all files is cleared, not only of this one.
- **You delete something in the tree.** That cannot be undone, and the steps before it are gone too.
- **You rename or move something.** The rename is no step. Only the steps after the last one that created, deleted or renamed a file stay. The older ones name paths that may not fit any more.

## Limits

- **An AI agent next to you costs you the history.** Every change it makes to a page that Dyadox has loaded clears all steps, also those of other files. Why not only the steps with this file go is not recorded.
- **Undoing a new page deletes it, whoever has written in it since.** For a file that was created, the step holds no change, only the text at that time. So undo deletes the file, with the text of another person in live editing, or of another program whose version you have been asked about. Redo is no better: if another program has created a file with this name meanwhile, redo replaces its text. Neither of them asks.
- **Naming a pasted picture empties the history.** It is meant to be one step, text and file name together. But the rename that belongs to it removes this step again, and all before it.
- **What you type while an undo is being saved cannot be undone, and the older steps in this file no longer work.** They do not fit the text any more, so undo skips them without a message. On your own computer this is a short moment, with a slow server a longer one.
- **A file that no longer fits is left out.** If its length is not the one that the step expects, undo skips this file and takes back the rest.

## In the code

| What | Where |
|---|---|
| Adding a change to a step | `record`, `merged` in [store.ts](../../app/src/core/store.ts) |
| One step for several changes | `transact` |
| Going back and forward | `undo`, `redo`, `applyStep` |
| Changes of others, renames, clearing | `rebaseHistory`, `moveHistory`, `clearHistory` |
| Tests | [live.test.ts](../../app/tests/live.test.ts) with another person, [storeTyping.test.ts](../../app/tests/storeTyping.test.ts) with renames |

What must always hold when you change this code:

- A change that a person makes goes through `setText`, `replaceRange`, `createFile` or `writeLayout`. They record it. What goes into the store in another way cannot be undone, unless the code calls `recordStep` itself, as it does when you choose the other version in a conflict.
- An action that changes several files runs in `transact`, or makes its changes directly one after the other, as dragging a box does. If it waits for something in between, it needs `transact`.
- The changes of a step fit the text as it is now, not the text as it was. If you change a text without `record`, move the history along or clear it.

<!-- verify: ignore Localonly -->
