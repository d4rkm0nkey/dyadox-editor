---
title: Decisions
---
# Decisions

Each page here answers the question “Why is it like this?” for one choice that would be expensive to change. Read it before you change something at this place. If you have better reasons today, write a new decision that replaces the old one.

Pages 1 to 12 were written afterwards, from the code, its comments and the Git history. What was decided is certain, because the code does it. The reasons are only as good as what was written down at that time. Where nothing was written down, the page says so. Under “You may also ask about” you find alternatives that the repo does not mention today. These pages cannot say whether they were weighed. The repo begins on 2026-12-05 with a commit of 67,000 lines (`1f1b80d`), and what was discussed before that is not in it. So these pages have the status *proposed* until a person who was there has confirmed or corrected them. Decision 13 was written on the day it was made, and it replaces decision 4.

<page-list from="Decisions" columns="number, title, status, date" sort="number"></page-list>

## Which decision needs which

Four decisions follow directly from the first one. An arrow means “makes this possible or necessary”. If you want to change a decision, look at what depends on it:

<flow direction="lr">
  text = [1 Text is the source](Decisions/0001-text-is-the-only-source-visual-tools-write-edits.md)
  pos = [2 Positions in a second file](Decisions/0002-dragged-positions-live-in-a-file-next-to-the-page.md)
  visual = [11 Visual mode hides Markdown](Decisions/0011-the-visual-mode-is-the-same-editor-with-the-markdown-hidden.md)
  state = [12 One unsaved state per file](Decisions/0012-one-unsaved-state-per-file.md)
  live = [10 Server only orders changes](Decisions/0010-the-live-server-only-orders-changes.md)
  lib = [9 Editor is a library](Decisions/0009-the-editor-is-a-library-behind-a-backend-interface.md)
  types = [3 Types are files of the docs](Decisions/0003-diagram-types-are-files-of-the-docs.md)
  frozen = [5 Format 1 is frozen](Decisions/0005-format-1-is-frozen-and-guarded-by-a-test.md)
  $text -> $pos: pixels must stay out
  $text -> $visual: no second model
  $text -> $state: one thing to protect
  $text -> $live: changes are text changes
  $lib -> $live: a page brings its server
  $types -> $frozen: old files stay valid
</flow>

[Decision 8](Decisions/0008-keep-elks-routes-draw-our-own-only-where-elk-cannot-know.md) is needed because of decision 2: a box that was dragged needs new lines. Decisions 6, 7 and 13 stand on their own.

## A new decision

`dyadox new decision "Title" --root internals` creates the page with the next number. Write down the options you did not take and what gets worse, on the day you decide. Nobody can recover that later.
