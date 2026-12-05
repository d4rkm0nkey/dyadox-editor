# Editing

Applies to **server spaces** and **drafts**. Repo spaces are read-only in the server; there the UI shows "Edit in repo" (link from `editUrlTemplate`) and, from M9, "Edit in browser".

Several people can edit the same page at the same time, as in Google Docs. The method, the protocol and the changes in the browser are described in [Live editing](../Architecture/Live-editing.md). The path for scripts and images is described in [Storage → Writing](../Architecture/Storage.md#writing-in-a-server-space). Here is the browser's view:

![States](Editing/states.viz)

## Cases

| Case | Server | UI |
|---|---|---|
| one person types | every `push` becomes a step, a checkpoint after a 3 s pause, the version is completed after a 10 min pause | "saved" as soon as all steps are confirmed |
| two people, different pages | steps in two files, both end up in the same open change set of the space, with two authors | SSE reports the other person's change in the tree |
| two people, same page | the slower `push` gets `behind`, the browser catches up and sends again | both immediately see the shared text and the other person's cursor |
| two people, same node in the diagram | the later change wins | graph redraws, the earlier change is visible in the history |
| page is renamed while someone types | `Files.Id` stays, subscription stays, `moved` to everyone | UI follows the new path, nothing is lost |
| page is deleted while someone types | `closed` with `deleted` | notice, text stays available for copying |
| person loses permission while editing | `closed` with `access` or `not-found` | notice, text stays available for copying |
| connection drops briefly | nothing, steps wait in the database | "not connected", keep typing. On reconnect `open` with `since`, catch up, send own steps. |
| server restarts | steps are in the database, the worker catches up on open checkpoints at startup | browsers reconnect as above, SSE is re-established |
| script writes the same page via `PUT` | becomes a step with `clientId = "api"` | appears live in the editor |
| license expired (after grace period) | `push` → `error` `license`, reading and following along still work | editor read-only, notice to admins |

## Why no "page is being edited" lock

Locks have to be released again: after a closed tab, a network outage or a vacation. With live editing there is no need for them. Whoever has a page open sees who else is working in it.
