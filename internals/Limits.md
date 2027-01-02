---
title: Known limits
covers:
  - app/src/core/store.ts
  - app/src/core/localBackend.ts
  - app/server/docsApi.ts
  - app/src/editors/GraphEditor.vue
---
# Known limits

This page collects what Dyadox cannot do, and where it can surprise you. It describes version 0.4.1 as of 2 January 2027, four weeks after the first commit in this repo. *Price* in the last column means: this follows from a decision and will stay. *Gap* means: nobody has closed it yet. Whether somebody is working on a gap is not written here. Look into the [issues](https://github.com/d4rkm0nkey/dyadox-editor/issues).

## You can lose text

Most of these were seen in a run, the others follow from the code. The first two can happen to everybody:

| What happens | Why | Will it stay? |
|---|---|---|
| Six windows of Dyadox are open in one browser, and nothing is saved in any of them until you close one. What you have typed in the window you close is lost, without a question, so close one in which you have typed nothing | Each window holds one request open to hear about changes, and a browser allows six to the same server. The save waits for a free one. [Start](Walkthroughs/Start.md#when-something-is-different) | Gap |
| You close the window right after your last key (within about a third of a second), and the last words are gone | The save on closing first looks at the disk, and the browser does not wait for the second request. [Saving](How-it-works/Saving.md#limits) | Gap |
| Another program writes in the milliseconds between look and save, and its text is lost | There is no lock that Git and other editors respect | Price of working on plain files |
| The computer loses power during a save, and half a file remains | The local server writes into the existing file. [The desktop app](How-it-works/Desktop-app.md) replaces it as a whole | Gap |
| You type in a file that is not UTF-8, for example in Windows-1252, and its special letters are “�” on the disk | The local server reads and writes each text as UTF-8. The desktop app opens such a file read only | Gap |
| Another program creates an attachment with the same name at the moment yours is stored, or before you take back a deletion, and yours replaces it without a question | Only texts are compared | Gap |
| A diagram is open in its editor, and another program changes the page above it. The text pane goes empty, and what you type there is not written | Nothing tells the diagram editor its new place. Go back to the page and open the diagram again. [Text to page](How-it-works/Text-to-page.md#each-change-makes-the-old-positions-wrong) | Gap |
| You undo the creation of a page, or redo it, and what another person or program has written in this file since is gone | The step knows only that the file did not exist before. [Undo](How-it-works/Undo.md#limits) | Gap |
| You close a window while live editing has no connection, and what you typed since is gone | The steps are only in memory. The browser asks before it closes. [Live editing](How-it-works/Live-editing.md#when-the-connection-breaks-or-never-comes) | Price of [decision 10](Decisions/0010-the-live-server-only-orders-changes.md) |
| A live server refuses your change, and your text disappears from the page | For example, the page became read only or too large. You get a message, but the text is not kept | Price of [decision 10](Decisions/0010-the-live-server-only-orders-changes.md) |
| Two people edit the same diagram in live editing, and its content is there twice | The step is larger than the change. [Live editing](How-it-works/Live-editing.md#limits) | Gap |

## Undo and line endings

| What happens | Why | Will it stay? |
|---|---|---|
| You change one word in a file with Windows line endings, and all its lines now end in `\n`. If Git stores the file with Windows line endings, it shows every line as changed | The page editor knows only `\n`. The desktop app puts the old line endings back | Gap |
| A file changes on the disk and you had nothing unsaved in it. Undo does not go back behind this change, in any file | The new text is loaded, and the history of all files is cleared. If you were asked and chose the other version, one undo brings yours back | Gap |
| You give a pasted picture a name, and the undo history is empty | The rename removes all steps, also its own | Gap |

## Diagrams

| What happens | Why | Will it stay? |
|---|---|---|
| A connection to a group is not drawn, and nothing is reported | Only boxes can be ends of a connection, and the parser does not complain | Gap |
| You drag a box inside its lane of a swimlane, and it goes back | Saved positions have no effect there. [Layout](How-it-works/Layout.md#limits) | Price of the text deciding about the lane |
| Boxes overlap after you moved one | The automatic layout does not know moved boxes. `dyadox render` reports it. [Layout](How-it-works/Layout.md#limits) | Price of [decision 2](Decisions/0002-dragged-positions-live-in-a-file-next-to-the-page.md) |
| A diagram in a card in indented columns cannot be edited in a preview | Its position is calculated wrongly, because one of two indentations is forgotten. [Text to page](How-it-works/Text-to-page.md#limits) | Gap |
| A renamed box keeps its old name in a `variant:` block | The editor changes only the base of a diagram | Gap |
| The same text looks a little different after an update | The meaning is frozen, the layout engine is not | Price of [decision 5](Decisions/0005-format-1-is-frozen-and-guarded-by-a-test.md) |

## Several windows, several versions

| What happens | Why | Will it stay? |
|---|---|---|
| After an update, the new editor talks to the old server | A daemon that is already running is used again, whatever its version. It ends one minute after the last window | Gap |
| Two windows show the same page, and the second one does not get what you type in the first | The daemon marks the change as your own for both of them. The second window asks when you type there. [Saving](How-it-works/Saving.md#seven-cases-that-a-timer-would-get-wrong) | Gap |
| The page in the window is old after the daemon was away | Nobody tells the editor that it has missed events. The look before each save still protects the file | Gap |

## Tools

| What happens | Why | Will it stay? |
|---|---|---|
| You have allowed scripts, and a script directly in a Markdown page runs in `render`, but not while you read or edit the page | The page editor leaves script blocks out. Put it into a `.viz` file | Gap |
| The editor marks nothing, and `check` still reports something | Rules about several pages, two spellings of one name and line breaks in a sentence are only in `check`. [Checking](How-it-works/Checking.md#limits) | Gap |
| `dyadox diff docs` reports no changes if `docs` is a symbolic link to another folder in the repo | Git does not follow the link. Use the path of the real folder | Gap |
| `check` says nothing about a dead link in a Mermaid block, and renaming the page does not correct it | The search for links skips code blocks. `dyadox build` does report the dead link. [Mermaid](How-it-works/Mermaid.md#limits) | Gap |
| `drift --fix` makes right line numbers wrong | You have added the embed in the same branch that also moves the code. [Drift](How-it-works/Drift.md#limits) | Gap |
| `drift` misses a moved range if the page embeds two ranges of one file | It takes the second one for a correction. [Drift](How-it-works/Drift.md#limits) | Gap |
| No pictures on a computer without a Chromium browser | Dyadox uses an installed browser instead of bringing one | Price of [decision 6](Decisions/0006-no-runtime-dependencies-pictures-come-from-an-installed-browser.md) |

## Large docs

The editor loads the texts of all pages and `.viz` files before it shows the first one, because links, search and the page tree need them. Measured in Chromium on a laptop, with generated pages of 2.8 KB, from opening the window to the text of the first page:

| Pages | Time |
|---|---|
| 100 | 0.8 seconds |
| 1,000 | 1.9 seconds |
| 1,300 | about 2.5 seconds |
| 1,500 | not all files are loaded |

**With about 1,400 files the local editor reaches a wall**, pages and `.viz` files counted together. It asks for each file with a request of its own, all at once, and Chromium refuses the rest (`ERR_INSUFFICIENT_RESOURCES`). Those are the files at the end of the list. If you open one of them, it says “This file could not be read”, and *Try again* loads it. If you open another page, nothing tells you that some are missing:

- Search and links do not know the missing pages. If you rename a page, the links in them are not corrected.
- If you remove a picture from a page, the editor can offer to delete the file although a missing page still shows it.
- The text of the missing pages is never overwritten.

This is a gap. The interface for the files has a function for all texts at once (`readTexts` in [backend.ts](../app/src/core/backend.ts)). The desktop app has it, the local server does not.

The desktop app shows at most 10,000 entries of a folder and opens no text file over 5 MB.

## Not described here

The search, the table editor, `dyadox build`, `dyadox diff` and the tools for AI agents (`dyadox mcp`). [Reference](Reference.md#where-to-find-what-these-pages-do-not-explain) says where their code is.

## Debts in the code

- **One editor per web page.** Store, settings and commands are single objects of their module, so `mountEditor` refuses a second editor.
- **Internal parts of CodeMirror.** Measuring blocks and reading HTML blocks use functions that CodeMirror does not promise to keep, and the Vim mode does the same with its package. Look at [livePreview.ts](../app/src/editors/livePreview.ts), [htmlBlocks.ts](../app/src/editors/htmlBlocks.ts) and [vimMode.ts](../app/src/editors/vimMode.ts) after each update.
- **Lists kept by hand.** A new command that writes must be added to `WRITING` in [lock.ts](../app/src/core/lock.ts). No test notices if it is missing.

<!-- verify: ignore ERR_INSUFFICIENT_RESOURCES -->
