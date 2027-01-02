---
title: How two people type in the same line
covers:
  - app/src/core/live.ts
  - app/src/core/textDiff.ts
---
# How two people type in the same line

In live editing every change is a small step with a position, and one server puts the steps of all people in one order. The server never changes a step. Each browser moves its own steps that are not confirmed yet over the steps of the others, so everybody ends up with the same text. The editor contains the browser half of this; the server half belongs to the page that embeds the editor. The local `dyadox` command has no live editing. There, two windows on the same page do not hear about each other until one of them is asked before it saves, see [How a keystroke reaches the disk](Saving.md).

## Sending whole texts cannot work

When you save alone, the editor sends the whole text, and a text somebody else wrote leads to a question. For two people in the same paragraph this would mean a question with every word. They need the change itself to travel, for example “replace character 9 by 5”. But a position is only true for one version of the text: if Ben types before Ann’s position while her step is on its way, character 9 is somewhere else when it arrives.

## One server decides the order, the browsers adapt

Every file has a version number that grows by one with each step. A browser sends its steps together with the version they were made for, and the server normally has two answers:

- The version is the current one: the step is taken, gets the next number and goes to everybody, also back to the sender. That is how the sender learns that it is confirmed.
- The version is old: `behind`. The server keeps nothing. The browser has the missing steps already or gets them next, moves its own step over them, and sends it again.

The server compares a number, applies the step to its copy of the text and sends it on. It never has to move a step, and it does not need to understand Markdown. All the hard work is in the browser, in [live.ts](../../app/src/core/live.ts), which keeps one CodeMirror state without a view per live file and uses [`@codemirror/collab`](https://codemirror.net/docs/ref/#collab) for the moving.

## Ann corrects a number while Ben finishes the sentence

The page says `Retries: 3`, version 7. At the same moment Ann replaces the 3 by a 5 and Ben adds “, then give up” at the end of the line. This was recorded with `live.ts` and a small server in memory. Ben’s step is refused once and taken the second time:

<sequence numbered="yes">
  Ann [person]
  Server
  Ben [person]
  note Ann, Ben: both see “Retries: 3”, version 7
  Ann -> Server: push at version 7: 3 becomes 5
  Ben -> Server: push at version 7: adds “, then give up”
  note Server: takes Ann’s step, now version 8
  Server --> Ann: steps from 8: confirmed
  Server --> Ben: steps from 8: 3 becomes 5
  note Ben: shows “Retries: 5, then give up”
  Server --> Ben: behind, version 8
  Ben -> Server: push at version 8: adds “, then give up”
  Server --> Ann: steps from 9: adds “, then give up”
  Server --> Ben: steps from 9: confirmed
</sequence>

On the wire a step is CodeMirror’s `ChangeSet` as JSON: numbers are characters that stay, a list replaces characters by a text. Ann’s step is `[9,[1,"5"],1]`: keep 9 characters, replace 1 by “5”, keep 1 (the line break). It fits a text of 11 characters. Ben’s text is already longer, so his browser turns it into `[9,[1,"5"],15]` before it applies it. Only the browser that has unconfirmed steps does this, never the server.

Ben’s own words were on his screen the whole time. He never waits for the server, and he does not notice that his first push was refused.

## A new text becomes a small step

The page editor produces steps by itself. But some places only know the text before and the text after: a file that was changed as a whole, a find and replace, the merge after a lost connection. For them [textDiff.ts](../../app/src/core/textDiff.ts) computes the step: first it compares line by line, then inside changed lines. Without it, such a change would be “replace everything” and would wipe out what others typed in the meantime.

The visual editors do not go through it yet when they change the content of a diagram. Such a change is sent as “replace the content of this tag”, even if only one line in it is new. For one person and for the file this makes no difference. For two people in the same diagram it does, see [Limits](#limits).

## When the connection breaks, or never comes

A connection begins with a greeting: the server sends `hello`. Then the browser opens the files it needs.

**The connection breaks.** Typing goes on, and the steps wait in the browser. After the reconnect the browser opens each file again and says which version it knows (`since`). The server sends the missed steps, and the waiting ones are moved over them. If the server no longer has the old steps, the browser asks for the whole text. Then it computes the difference between its last confirmed text and this one. It treats this difference like one large step of somebody else and moves your waiting steps over it. If you close the window before that, they are gone. The browser asks first.

**A page was loaded long before it became live.** The same merge is used when a file is opened for the first time: the last text that is known to be stored is the common start, your changes since then are one side, the server’s text is the other. So neither side is lost.

**Live editing cannot be reached at all**, for example behind a proxy that blocks WebSockets. After 10 seconds or three failed tries without a first `hello`, the editor gives up and saves the files as usual, with everything you typed until then. If the server has no versions, the editor asks about a conflict at this moment even if nobody else has written, because it no longer knows the text your changes began with. This is a gap. Choose your own text then. After the first `hello` it never gives up: a break then means waiting.

**Undo.** If undo brought back your earlier text, it would delete what others typed since. So the history keeps changes, not texts, and undo takes back only your own, wherever it is now. See [One undo for all files](Undo.md#other-peoples-changes-stay).

**The server refuses a step** because the page became read only, the text is too large, the license does not allow it or the step is not valid. Then the browser takes its unconfirmed steps back, shows the server’s text and tells you that your change was taken back. Keeping them would mean showing a text that exists nowhere else.

**Many emojis are two or more characters long** for JavaScript. All positions count UTF-16 units, and `textDiff.ts` never cuts such a pair in the middle.

## How we know that everybody ends up with the same text

[live.test.ts](../../app/tests/live.test.ts) lets several browsers type at random against a simulated server. Messages arrive late, and connections break in the middle. In the end every browser must have the server’s text. One run shows how often the difficult path is taken:

```text
$ npx tsx tests/live.test.ts
live: ok {"behind":1304,"drops":129,"rejoins":128,"accepted":1608}
```

Almost as many refused pushes as accepted ones: `behind` is not an error, it is how the protocol works.

## Limits

- Somebody has to write the server. The editor defines the messages (`LiveIn`, `LiveOut`), and the embedding page translates them for its server.
- Text is merged, not meaning. Two people who change the same word get both changes next to each other. The text is the same for everybody, but it may make no sense.
- **One moment is not covered.** If you change a page that is not live yet, for example by a find and replace, and open it while that save is still running, the change arrives twice: once as a file and once as a step.
- **Two people who edit the same diagram at the same moment get its content twice**, one version after the other, because each step replaces the whole content of the tag (`replaceRange`). In a run with one new connection and one renamed box, the text afterwards contained both versions. With the small step from `textDiff.ts` the same two changes gave the right text.

## In the code

| What | Where |
|---|---|
| Messages in both directions | `LiveIn`, `LiveOut` in [live.ts](../../app/src/core/live.ts) |
| Opening and merging | `opened`, `restart` |
| Steps of others, confirmation of own ones | `steps`, `push` |
| From two texts to a step | `diffChanges` in [textDiff.ts](../../app/src/core/textDiff.ts) |
| Connection to the store | `liveFiles` in [store.ts](../../app/src/core/store.ts) |
| How a page provides a server | `live` in [backend.ts](../../app/src/core/backend.ts) |

What must always hold when you change this code:

- At most one push per file is on its way. The next one goes out after the confirmation or after `behind`.
- The text of the CodeMirror state in `live.ts` and the text in the store are equal from the moment a file is live (`opened`). If you change one, tell the other.
- A file must be either live or saved with `writeText`, never both. `followLive` decides it, and it has the gap described above.
