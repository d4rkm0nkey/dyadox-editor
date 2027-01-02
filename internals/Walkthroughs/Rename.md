---
title: You rename a page
covers:
  - app/src/core/ops.ts
  - app/src/core/linkCheck.ts
---
# You rename a page

When you rename a page in the tree, its folder is renamed with it, and every link that would be broken afterwards gets a new address, in all pages. First the files are renamed. If one of them fails, the others are taken back, and no link has been touched. The links change after that.

## The example

The docs have a page `Processes/Returns.md` with a subpage in `Processes/Returns/`. You rename it to *Complaints*. Two names change, and every page with a link to them must follow:

<columns>
<card title="Before">
<file-tree>
  README.md: links to Returns
  About.md: links to Returns
  Processes/
    Returns.md: links to its subpage
    Returns/
      Credit note.md: links back
    Shipping.md: links to Returns
</file-tree>
</card>
<card title="After">
<file-tree>
  README.md
  About.md
  Processes/
    Complaints.md
    Complaints/
      Credit note.md
    Shipping.md
</file-tree>
</card>
</columns>

In the tree only two names are different, but five pages have a link that must change. These are the requests with which the editor writes, recorded in the running app. First come the two renames, then the pages. The pages are sent at the same time, so their order can be different next time:

```text
POST /api/rename  Processes/Returns.md → Processes/Complaints.md
POST /api/rename  Processes/Returns    → Processes/Complaints
PUT  About.md                            …[R](Processes/Complaints.md)
PUT  Processes/Complaints/Credit note.md …[Returns](../Complaints.md#credit)
PUT  Processes/Complaints.md             …[Credit note](Complaints/Credit%20note.md)
PUT  Processes/Shipping.md               …[R](Complaints.md)
PUT  README.md                           …[Returns](Processes/Complaints.md#credit)
```

## Step by step

1. **Save what waits.** `relocate` in [ops.ts](../../app/src/core/ops.ts) refuses if the new name exists. Then it saves all open texts and loads those that are not loaded yet.
2. **Hold back all saves.** As long as files move, nothing is saved. A save under the old name would create the page a second time.
3. **Rename the files**, one after the other: the page, then its folder. For Dyadox, `Returns.md` and the folder `Returns/` are one entry.
4. **Compute the new links.** `planRelinks` in [linkCheck.ts](../../app/src/core/linkCheck.ts) is a pure function: old names, new names and texts go in, new texts come out. It runs once before the renames to find the pages, and again afterwards, because you may have typed in the meantime.
5. **Write the changed pages** like normal changes, each with its own save.

## Links change in both directions

It is easy to forget the second direction. The links *to* the page need the new name. But the links *in* the page start from a new place, so they can break as well if you move it to another folder. The function therefore asks the same question for every link in every page: which file did it lead to before, and does it still lead there? It writes only if the answer is no. In this plan for a move to `Support/Complaints.md`, two links stay as they are:

| Page | Link before | Link after |
|---|---|---|
| `README.md` | `Processes/Returns.md#credit` | `Support/Complaints.md#credit` |
| `Support/Complaints.md` (moved) | `Returns/Credit%20note.md` | `Complaints/Credit%20note.md` |
| `Support/Complaints.md` (moved) | `../README.md` | stays, it still leads there |
| `Support/Complaints/Credit note.md` (moved) | `supersedes: ../Returns.md` in the front matter | `../Complaints.md` |
| `Support/Complaints/Credit note.md` (moved) | a link in inline code | stays, it is an example |

`dyadox check` uses the same function that reads the links. So what the check calls a link is also what gets renamed.

## When something goes wrong

**The folder cannot be renamed**, for example because the disk is full. The page already has its new name. It is renamed back, and you see the error. No link was changed.

**One of the links cannot be saved.** The new names stay. The page with this link counts as “not saved” and is tried again when you press Ctrl+S, type in that page or close the window. This is the same record as in [How a keystroke reaches the disk](../How-it-works/Saving.md).

**A server with transactions does better.** The interface `Backend` has an optional function `apply`: all renames and all texts in one request, all or nothing. The local server does not have it. The desktop app has it and takes everything back if one part fails, but a crash in the middle can still leave half of it.

**You undo afterwards.** A rename is not an undo step. What you typed before it can still be undone, in the file with the new name and with the new links. Only the steps up to the last one that created, deleted or renamed a file are gone ([One undo for all files](../How-it-works/Undo.md#when-the-history-is-cleared)).

**Somebody renames a file outside Dyadox.** If one file disappears and another one with the same content or the same file name appears within four seconds, Dyadox assumes a rename. It does not change anything by itself but offers to update the links.

## Limits

- The heading of the page does not change, and the tree shows the heading. So the old name is still visible until you change it.
- The line `order:` in the parent page keeps the old name. The renamed page then stands at the end of its folder.
- Links in reference style (`[text][id]`), links around an image and file names with parentheses are not found.
- If a subpage is open while you rename its parent in the dialog, the editor stays on the old address and says that the page does not exist. Nothing is lost: open it again in the tree. Do not click “Create again”, or you have the page twice.

<!-- verify: ignore Support/Complaints.md, ../Complaints.md, Complaints.md -->
