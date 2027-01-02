---
title: How Dyadox finds pages that may be out of date
covers:
  - app/server/drift.ts
---
# How Dyadox finds pages that may be out of date

A page of docs says which code it is about, and `dyadox drift` compares this code with the branch you want to merge into. If it has changed and the page has not, the page is reported. The command does not know whether the page is wrong. It only says where to look.

## One pull request, two pages

Two pages embed a part of `upload.js`. Then a pull request adds an import at the top of the file and a line inside the function `upload`:

```text
$ dyadox drift docs --base main
Retry.md
     5  check   Lines 10-12 in ../src/upload.js have shifted, the same code is now at 12-14 → lines="12-14"
Upload.md
     5  check   The embedded code (../src/upload.js, lines 3-8) changed in the MR, the page did not. […]

Check 2 places (compared with main).
```

The two findings are different. In `Retry.md` the text is still right and only the numbers are wrong. With `--fix`, drift corrects them. In `Upload.md` the code that the text explains has changed, and only a person can say whether the text still fits.

## A page can name its code in three ways

- It **embeds** lines: `<code-file src="…/store.ts" lines="468-484">`. This is the most exact way.
- It **links** to a file.
- It names files or patterns under **`covers:`** in its front matter. This is for pages that explain something without showing it. Most pages here do it.

Code without a page is not reported. A new part of the program that has no page stays invisible for this command.

## Following lines through a change

To tell the two cases apart, drift carries each range through the changes that Git reports (`mapRange`). In the example above, two lines were added: one before line 1, one between lines 4 and 5.

| The page shows | The new lines are | Result |
|---|---|---|
| lines 3–8 | one before, one inside | the code has changed |
| lines 10–12 | both before | the same code, now at 12–14 |

A line that is added directly before or after a range does not count as inside.

## What it reports, and what it repairs

| In the code | `dyadox drift` says | `--fix` |
|---|---|---|
| a file was renamed or moved | where it is now | corrects the path |
| lines were added or removed above the range | the new line numbers | corrects the numbers |
| the embedded range, a linked file or a file from `covers:` changed | that it changed and the page did not | changes nothing |
| the same, and the page was changed in this branch too | nothing to do, the page is only listed as adjusted | |
| the file was deleted | an error, also if the page was changed | changes nothing |

A pattern under `covers:` is less exact: a deleted or renamed file is reported like a changed one, and `--fix` leaves the path as it is.

The exit code is 1 if a page embeds or links a deleted file. With `--strict` it is 1 for every finding that `--fix` has not corrected. So a pipeline can show the list without blocking a pull request.

## Older drift needs the whole history

Drift compares with the branch you want to merge into, so it does not see what earlier branches have missed. `dyadox drift --all` does: it compares each page with the code at the time when this page was last changed. For that it needs the full Git history, which most pipelines do not fetch by default.

## Limits

- **A new embed is judged wrongly.** Drift assumes that the numbers in a page belong to the old code. If you write a page, or add an embed, in the same branch that also moves this code, your numbers are right already. Drift reports a shift anyway, and `--fix` makes them wrong. So read the list before you use `--fix`.
- **A changed page counts as checked.** If you correct a typo in a page whose code has changed, drift lists the page as adjusted.
- **Moved lines are missed if a page embeds two ranges of the same file.** It takes the second one for a correction of the first. A changed range is still reported.
- **Closed pages are left out.** A page with a status such as `superseded` is never reported, not even if it links a deleted file.
- **A wide pattern is useless.** With `covers: app/**` every pull request would report the page, and soon the list is ignored.

## In the code

| What | Where |
|---|---|
| Collecting the references of all pages, comparing, correcting | [drift.ts](../../app/server/drift.ts) |
| A range through a diff | `mapRange` in the same file |
| Tests | [drift.test.ts](../../app/tests/drift.test.ts) |

What must always hold when you change this code: every finding has a line and a column, because agents and pipelines need them to find the place. And `--fix` must only change what has one possible answer. For new embeds it does not keep this yet.

<!-- verify: ignore Retry.md, Upload.md -->
