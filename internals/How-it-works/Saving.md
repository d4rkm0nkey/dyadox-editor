---
title: How a keystroke reaches the disk
covers:
  - app/src/core/store.ts
  - app/src/core/localBackend.ts
  - app/server/docsApi.ts
---
# How a keystroke reaches the disk

From the first keystroke until exactly this text is on the disk, Dyadox keeps one record about the file: its text waits, its save failed, or it met a conflict. As long as the record exists, no text from outside takes the place of yours. And before a save, the file is compared with what your change began with: if another program wrote there, Dyadox asks you and writes nothing. This page follows one keystroke to the disk and then breaks it in several ways.

## You are not the only one who writes

The docs are plain files in a Git repo. While a page is open in Dyadox, `git pull` replaces it, an AI agent changes it, or you fix a typo in another editor. There is no lock, and nobody asks first. So the editor has to get two things right at once: your typing must reach the disk without a “Save” button, and a change that arrives meanwhile must not disappear.

## “Save after a pause” loses the other text

The first version had only a timer: after each keystroke it waited a moment and then wrote the whole text. Changes from outside are loaded as soon as the file watcher reports them, except while the timer runs, because then your text is the newer one. This is how Dyadox worked in its first version (commit `1f1b80d`), and it has a hole as wide as the timer:

![An agent saves while your text waits, and its change is gone](Saving/overwrite.viz)

Both texts are “newer” than what they started from, and the timer cannot know that. A second hole was next to it: if a save failed, for example because the disk was full, an error message appeared, but the header said “Saved”. The text was still only in the window.

## One record per file, from the first keystroke until it is stored

The store ([store.ts](../../app/src/core/store.ts)) closes both holes with one idea: whether a text is stored is not a question about timers, it is a **state of the file**. The record begins with the first keystroke and ends only when exactly the text in the window is on the disk, or when you give your text up (you take the other version, or delete the file). A file in live editing has no such record. The field that matters most is `base` (the comments are shortened):

```ts
interface Unsaved {
  why: 'waiting' | 'failed' | 'conflict';
  base: string;
  sent?: string;        // sent, and nobody knows whether it arrived
  question?: Question;  // the open question of a conflict
}
```

`base` is the text that was on the disk when your change began. With it, the store can later tell two situations apart that look the same without it: “the disk still has what I started from” and “another program wrote there”.

Follow the arrows that leave *Waiting*. Only one leads to *Stored*, and no arrow leads from a state with your text in it to *Stored* without a save or a decision by you:

<states direction="tb">
  Stored: no record
  Waiting: 350 ms after the last key
  Failed [error]: “Not saved”
  Conflict: the person is asked
  Stored -> Waiting: first keystroke / remember base
  Waiting -> Stored: this text is written
  Waiting -> Failed: cannot write, read only, file deleted
  Failed -> Conflict: other text found
  Waiting -> Conflict: other text on the disk
  Failed -> Stored: a later save succeeds
  Conflict -> Stored: “Save mine” or “Load the other”
  Conflict -> Failed: “Save mine” cannot write
</states>

Typing alone never leads out of *Failed* or *Conflict*. Otherwise the warning in the header would disappear although nothing has been saved. They end with a save that succeeds or with your decision. The picture leaves out some ways, above all this one: if you typed on while a save was running, that save leads to *Waiting* instead of *Stored*, because the last letters still have to be saved.

## Before it writes, it looks

The local server is simple: it writes what it gets, and it has no versions that would let it refuse an old one. So the store reads the file right before every save and compares. If a change is reported while it reads, it reads again (the loop with `missed`). A file that has disappeared is not created anew (`deletedOutside`). The important line is the one with `includes`: four texts on the disk are fine, everything else was written by another program:

<code-file src="../../app/src/core/store.ts" lines="468-484" title="store.ts: the look before the save"></code-file>

- `u.base`: the disk still has what your change began with. This is the normal case.
- `u.sent`: an earlier save failed, but it did arrive, only its answer got lost. Without this the store would ask you about your own text.
- `seen`: you decided to save over a text you have seen, and it is still that one.
- The text in the window: another program wrote the same, there is nothing to do.

A server that has versions does not need the look: the store sends the version it knows, and the server refuses if it is no longer current. So nothing can happen between the look and the save. The [desktop app](Desktop-app.md) does it like this, and so can a page that [embeds the editor](../Guides/Embed-the-editor.md).

## The same scene today

This is the scene from above, recorded with the store of today and a server that prints each call. The store’s `GET` is the look before the save, and the message after it is the question that replaces the loss:

<sequence numbered="yes">
  You [person]
  Store
  Daemon
  Docs folder
  You -> Store: types “Local only.”
  note Docs folder: another program writes “Port 5181.”
  Daemon --> Store: event: Ports.md changed
  note Store: own text waits, so it is not replaced
  Store -> Daemon: GET Ports.md, 350 ms after the key
  Daemon --> Store: “Port 5181.”, but base was “Port 5180.”
  Store --> You: “Someone else changed Ports.md”
  alt: “Load the other version”
  Store -> Daemon: GET Ports.md
  Daemon --> Store: “Port 5181.”
  Store --> You: shows it, yours is one undo step back
  else: “Save mine anyway”
  Store -> Daemon: GET Ports.md, still the text you saw?
  Store -> Daemon: PUT Ports.md, your text
  Daemon -> Docs folder: writes your text
  end
</sequence>

Why does it not merge? For two people who type at the same time Dyadox does merge, letter by letter, but that needs a server that puts all changes in one order: see [Live editing](Live-editing.md). Here there are only two finished texts. Why the local editor asks instead of merging them line by line is not recorded; the effect is that it never produces a mixture of two texts.

## Seven cases that a timer would get wrong

**You type while a save is running.** Saves of one file run strictly one after the other (`inLine`). When the first one is done, its text becomes the new `base`, the record stays, and the next save builds on it. In a recorded run with a server that needs 300 ms per write:

```text
    0 ms  you     type "b"
  350 ms  store   PUT "a\nb"
  450 ms  you     type "c"
  650 ms  server  stored
  800 ms  store   PUT "a\nbc"
```

**The echo of your own save.** The daemon watches the folder and reports every change, yours too. If your own echo counted as a change from outside, the window would load the file again after every save, for nothing. So the daemon remembers the hash of what it wrote for 1.5 seconds (`OWN_MS`) and marks an event as `own` only if the file on the disk has one of these hashes. Comparing the time alone would hide a real change that comes right after a save. But the mark goes to all windows. So a second window on the same page ignores the change too, keeps showing the old text, and asks you when you type there.

**Two changes within 50 ms.** The file watcher reports only the first one. After each new or changed file, the daemon therefore looks again 100 ms later and reports the file once more if it changed since (`report` in [docsApi.ts](../../app/server/docsApi.ts)).

**The file is deleted while you type**, for example by `git checkout`. Writing it again would bring back a file that was removed on purpose. So it is not written, and the header says “Not saved”. Instead of the page you see that it was deleted, with a button that creates it again from your last text. If the file comes back unchanged, your text is saved by itself; if it comes back with another text, you are asked.

**The file exists but cannot be read.** Only a missing file counts as empty. Everything else (no permission, too large, no connection) keeps the page closed with the reason, and nothing is ever written to it. An empty page would invite you to type, and the save would replace a text nobody has seen.

**You click “Load the other version” and keep typing.** What you typed after the click was meant for the other text, so it is moved over and continues there. The switch is one step in the history: one undo brings your own text back.

**You rename the page while it waits.** Saves are held back while files move (`withoutSaves`), and the record moves along to the new name. Otherwise a save under the old name would create the page a second time. The details are in the walkthrough [You rename a page](../Walkthroughs/Rename.md).

## A random test finds the combinations

Each of these cases has a test, in [storeTyping.test.ts](../../app/tests/storeTyping.test.ts), [libTextLoss.test.ts](../../app/tests/libTextLoss.test.ts) or [outsideChange.test.ts](../../app/tests/outsideChange.test.ts). But the next bug is in a combination of them. So [storeRandom.test.ts](../../app/tests/storeRandom.test.ts) plays them at random: 30 actions per run (type, another program writes, delete, rename, lock, answer the question, undo) against a server that is slow and fails at random. There are four kinds of this server: with or without versions, and with or without several changes in one step. It has its own clock, so waiting costs no time, and fixed seeds, so every failure can be repeated. Afterwards it asks two things above all. Is every word that was typed on the disk, still waiting, or given up on purpose? And was no text of another program replaced without a question?

This is a part of run number 44 with the simplest server (`plain single`: no versions, file by file). The number in front is the time in milliseconds, `v7` a version number that counts across all files. `<t1>` is a word that was typed, `<e2>` one that another program wrote. In `C.md` another program writes while your text waits, the question appears (`asked`), the answer is “Save mine anyway” (`mine`), and your text is written. The other files are saved in between as if nothing had happened:

```text
$ npx tsx tests/storeRandom.test.ts plain single 44
…
1000 typed C.md <t1>
1100 outside C.md <e2> v6
1200 typed B/Q.md <t3>
1410 asked C.md
1600 typed B.md <t4>
1618 wrote B/Q.md v7 "[b](../B.md)\n<t3>"
2000 typed B/P.md <t5>
2113 wrote B.md v8 "[a](A.md) [p](B/P.md)\n<t4>"
2379 wrote B/P.md v9 "[a](../A.md) [q](Q.md)\n<t5>"
2400 mine C.md
2520 wrote C.md v10 "[q](B/Q.md)\n<t1>"
…
no problem
```

`npm test` plays 500 runs for each of the four kinds of server, 2,000 in all, in about three seconds. If you change something in the store, run many more: `RUNS=5000 npx tsx tests/storeRandom.test.ts`.

## Limits

- **With six windows in one browser nothing is saved.** Each window holds one request open to hear about changes, and a browser allows six to one server. The save waits for a free one, and the header says “Saving …” until you close a window.
- **The moment between look and write is open.** If another program writes in exactly these few milliseconds, its text is lost. Closing this gap would need a lock that every program respects, and Git, agents and other editors do not know one. The random test counts these cases as “unavoidable”; with a server that has versions it requires that there are none.
- **Closing the window right after the last key loses the last words**, without a question. The window tries to save when it closes, but the look before the save takes one request, and the browser does not wait for the second one. The header does not warn you: it says “Saved” while the change is still waiting. Measured with the built app in Chromium: closed 350 ms after the key, the text is gone; after 380 ms it is there.
- **Only UTF-8 survives.** The local server reads and writes each text as UTF-8. If you type in an older file in Windows-1252, its “ü” is a “�” on the disk after the next save. The desktop app opens such a file [read only](Desktop-app.md#a-file-comes-back-in-the-form-it-had).
- **The local server writes in place.** If the computer loses power in the middle of a write, half a file can remain. The desktop app normally writes to a second file and renames it, see [its page](Desktop-app.md). If you build the same here, hide the second file as well: the watcher of the daemon ignores a fixed list of names (`IGNORED` in [fsStorage.ts](../../app/server/storage/fsStorage.ts)), not every name that begins with a dot.
- **Two windows on the same page do not see each other's changes**, see the echo above. No text is lost, because the second one asks before it saves.
- **A text from outside ends the undo history** of all files if nothing of yours was waiting. See [One undo for all files](Undo.md#when-the-history-is-cleared).
- **An open diagram editor does not follow a change on the disk**, see [How a text becomes a page that knows its place](Text-to-page.md#each-change-makes-the-old-positions-wrong).

## In the code

| What | Where |
|---|---|
| The record and its changes | `Unsaved`, `markUnsaved`, `setWhy`, `clearUnsaved` in [store.ts](../../app/src/core/store.ts) |
| Every change by an editor | `setText`, `replaceRange`, then `commit` |
| Saving | `scheduleSave`, `saveNow`, `saveOnce`, `unchangedOutside` |
| A change from outside | `connectEvents`, `takeOutside` |
| The question and both answers | `askConflict`, `takeTheirs` |
| Recognizing the echo of a save | `markOwn`, `isOwn` in [docsApi.ts](../../app/server/docsApi.ts) |

What must always hold when you change this code:

- A file has a record as long as its text in the window may differ from the stored one. Give `markUnsaved` the text from before the change, and call `clearUnsaved` only after the new one is stored or given up on purpose. Files in live editing have no record.
- Before a text from outside goes into `texts`, check `hasOwnText`, and again after every `await`: the person may have typed while it was being read.
- All writes of a text go through `saveOnce`, or through `moveWithTexts` while files are renamed. A second way to write would skip the look.

The decision behind it is [One unsaved state per file](../Decisions/0012-one-unsaved-state-per-file.md).
