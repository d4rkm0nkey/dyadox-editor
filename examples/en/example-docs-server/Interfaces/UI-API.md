# UI API

Endpoints for the Vue app. Authentication by cookie. The file endpoints match the POC (`app/server/docsApi.ts`), just with `/api/spaces/{space}` in front.

## Sign-in and person

| # | Method | Path | Role | Response | Step |
|---|---|---|---|---|---|
| 1 | GET | `/auth/login?returnUrl=` | – | 302 to the identity provider | S2 |
| 2 | POST | `/auth/logout` | signed in | 302 to sign out at the IdP | S2 |
| 3 | GET | `/api/me` | signed in | `{ id, name, email, isSystemAdmin, groups[], license: { editorLimitReached } }` | S2 |
| 4 | GET | `/api/me/keybindings` | signed in | `{ bindings[] }` as in the POC, but in `UserSettings` instead of `~/.config` | S2 |
| 5 | PUT | `/api/me/keybindings` | signed in | `{ ok }` | S2 |

`/signin-oidc` and `/signout-callback-oidc` are provided by the OIDC middleware and are not counted.

## Navigation

| # | Method | Path | Role | Response | Step |
|---|---|---|---|---|---|
| 6 | GET | `/api/nav` | signed in | tree of all **visible** spaces: `[{ slug, name, kind, hasOwnAccess, role, children[] }]` | S3 |
| 7 | GET | `/api/resolve?link=space:retoure-api/Credit-note.md` | signed in | `{ space, path, title }` or 404 | S6 |

*`hasOwnAccess` marks in the tree where a space with its own permissions begins (rule 4 in the concept). Invisible intermediate spaces are dropped, their visible children move up.*

## Files of a space

| # | Method | Path | Role | Request | Response | Step |
|---|---|---|---|---|---|---|
| 8 | GET | `/api/spaces/{space}/files` | Read | – | `{ root, files: [{ path, type }] }` as in the POC, plus `{ kind, readOnly, editUrl }` | S3 |
| 9 | GET | `/api/spaces/{space}/file?path=&rev=` | Read | `rev` optional (revision id) | current text including live steps, `ETag` | S3 |
| 10 | PUT | `/api/spaces/{space}/file?path=` | Edit | text or raw file, `If-Match` or `If-None-Match: *`. The editor now only uses this for creating; changes go through endpoint 20. | `{ ok }`, `ETag` | S3 |
| 11 | DELETE | `/api/spaces/{space}/file?path=` | Edit | – | `{ ok }` (file or folder) | S3 |
| 12 | POST | `/api/spaces/{space}/rename` | Edit | `{ from, to }` | `{ ok }` | S3 |
| 13 | POST | `/api/spaces/{space}/mkdir` | Edit | `{ path }` | `{ ok }` | S3 |
| 14 | GET | `/api/spaces/{space}/raw/{**path}` | Read | – | raw file with MIME type, `ETag`, `Cache-Control: private, max-age=60` | S3 |

Writing endpoints only apply to spaces of kind `Server` and `Draft` (otherwise 409 `read-only-space`). Renaming pages and adjusting the links remains the UI's job (`src/core/ops.ts`): it sends several `PUT` and one `rename`. A dedicated batch endpoint is only needed once that becomes too slow.

## Versions, links, comparison

| # | Method | Path | Role | Response | Step |
|---|---|---|---|---|---|
| 15 | GET | `/api/spaces/{space}/history?path=&limit=&cursor=` | Read | without `path`: change sets `{ items: [{ changeSet, at, author, kind, message, sourceCommit?, files }] }`; with `path`: revisions `{ items: [{ revision, changeSet, at, author, deleted, previousPath? }] }`, each with `nextCursor` | S10 |
| 16 | GET | `/api/spaces/{space}/backlinks?path=` | Read | `[{ space, path, title, kind: link/embed }]`, only from visible spaces | S6 |
| 17 | GET | `/api/spaces/{space}/compare?with={otherSpace}` | Read (both) | `[{ path, status: added/removed/changed }]`. The UI fetches the contents itself, the visual diff runs in the browser. | S10 |

## Search, events and live editing

| # | Method | Path | Role | Response | Step |
|---|---|---|---|---|---|
| 18 | GET | `/api/search?q=&space=&limit=` | signed in | `[{ space, spaceName, path, title, snippet }]`, `space` narrows to one space and its sub-spaces | S6 |
| 19 | GET | `/api/events?spaces=a,b` | signed in | SSE stream for tree and spaces, see below | S3 |
| 20 | GET | `/api/live` | signed in, per file Read or Edit | WebSocket for live editing. Protocol: [Live editing](../Architecture/Live-editing.md#protocol) | S9 |

*Two channels with a clear job each: SSE reports that something changed in the space (tree, publications, permissions). The WebSocket carries the steps of the files that are currently open. A tab only opens the WebSocket once it shows a file of a server space or draft.*

## Drafts for repo spaces (M9)

| # | Method | Path | Role | Response | Step |
|---|---|---|---|---|---|
| 21 | POST | `/api/spaces/{space}/drafts` | Edit | `{ draftSpace: "retoure-api~edit-k3x9" }`. After that, the normal file endpoints on the draft. | S11 |
| 22 | POST | `/api/spaces/{draftSpace}/submit` | Owner | `{ title, description }` → `{ changeRequestUrl }` | S11 |

Discarding a draft is `DELETE /api/v1/spaces/{draftSpace}` (admin API).

## Events (SSE)

```text
event: file
data: {"space":"retoure","event":"change","path":"Flow.md","own":false,"by":"Cem Yılmaz"}

event: space
data: {"space":"retoure-api","event":"published","changeSet":"0193a2ff-…","sourceCommit":"3f9c2e1"}

event: nav
data: {"reason":"access-changed"}

: ping                                   ← every 25 s, keeps proxies open
```

- `event` for files is named as in the POC (`add`, `change`, `unlink`, `addDir`, `unlinkDir`).
- `own` is `true` if the change came from the same browser session (header `X-SuperDoc-Client` when writing). The POC currently guesses this via a time window.
- The source is the outbox worker (`ContentChanged` and others), not the write path itself. That way changes from a second instance arrive too.
- Each connection filters with `GetVisibleSpacesAsync`. If `AccessVersion` changes, the hub recalculates visibility and sends `nav`.
- No replay of missed events. After a disconnect the UI reloads the file list.
