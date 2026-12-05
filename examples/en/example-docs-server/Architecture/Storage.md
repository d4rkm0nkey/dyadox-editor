# Storage

All content lives in **PostgreSQL**. The model follows the idea of Git (immutable content, addressed by its hash), but in tables. That way writing, versioning, the index job and the event happen in **one transaction**. There is no state next to the database, no folders on a volume and no Git library. Git is only an **export format** now.

## Why not folders and Git

The first draft had three stores: folders with the current state, a Git repo per space and a database for the index. The reasons for the switch:

| Problem with folders + Git | With content in PostgreSQL |
|---|---|
| no shared transaction: file written, commit missing, index stale | one transaction for everything |
| publishing needs folder swapping and rollback | one transaction, MVCC shows old or new |
| auto-commit worker, because Git wants deliberate commits but the editor changes continuously | change sets per space, formed at the checkpoint |
| backup needs a global lock so that files and DB match | `pg_dump` or the customer's PostgreSQL backup |
| volume in the container, difficult on network storage | stateless container, several instances possible later |
| LibGit2Sharp with a native library | none |

**What is lost:** a server space cannot be fetched live with `git clone`. Whoever wants to work with Git takes a repo space. A read-only Git mirror for server spaces can be added later (see [Implementation](../Implementation.md#open-decisions)).

## Terms

| Term | Table | Meaning |
|---|---|---|
| Blob | `Blobs` | a file content, key = SHA-256. If the same content occurs a hundred times, it is stored once. |
| File | `Files` | current state: `(SpaceId, Path) → BlobHash`, plus a fixed `Id` that stays when renaming, and the versions for live editing. Reading only uses this. |
| Step | `DocSteps` | a small live change to a text file, see [Live editing](Live-editing.md) |
| Revision | `FileRevisions` | a change of a path: new blob, deleted (`null`) or renamed (`PreviousPath`) |
| Change set | `ChangeSets` | what belongs together, like a commit: a publication or an editing session in the space, also with several authors |
| Outbox | `OutboxEvents` | events processed after the commit: index, SSE, license counting |

## Checking paths

`SpacePath` is a value type that can only contain valid paths (port of `normalizePath` from the POC). That stays necessary even without a file system: paths end up in links, in the export and in the MR.

| Rule | Example | Result |
|---|---|---|
| `\` becomes `/`, empty and `.` parts are dropped | `Architektur\\.\container.viz` | `Architektur/container.viz` |
| `..` is forbidden | `../../etc/passwd` | 400 `invalid-path` |
| leading `/` | `/x` | `x` |
| drives, `:` | `C:/x` | 400 |
| control characters, `\0` | | 400 |
| hidden parts (`.git`, `.superdoc`) | `.git/config` | 400 |
| length | > 400 characters or > 32 levels | 400 |
| Unicode | normalized to NFC | `Ü` as one character, wherever it comes from |

Folders do not exist as rows of their own. `GET /files` derives them from the paths. The space remembers empty folders (after `mkdir`) as a placeholder file `Folder/.keep`, which the UI does not show.

## Writing in a server space

Two paths that end at the same counters in `Files`:

| Path | Who | How |
|---|---|---|
| **Live** | editor in the browser, for text files | steps via WebSocket, see [Live editing](Live-editing.md) |
| **Whole file** (`PUT`) | scripts and API, new files, raw files such as images | with `If-Match`, as described below |

![Write](Storage/write.viz)

- **Text files via `PUT`:** `If-Match` contains the ETag of the current text. If it matches, the server computes the difference (`TextChanges.Diff`) and accepts it as a step, just like a live step with `clientId = "api"`. Browsers that have the file open see the change immediately. If it does not match, 409 `edit-conflict` follows.
- **Raw files** (images) have no steps and are replaced directly:

  ```sql
  UPDATE "Files" SET "BlobHash" = @new, "UpdatedAt" = now(), "UpdatedBy" = @user, "RevisionId" = @rev
  WHERE "SpaceId" = @space AND "Path" = @path AND "BlobHash" = @ifMatch;
  -- 0 rows: file changed or deleted → 409 edit-conflict
  ```

- **New files:** `INSERT … ON CONFLICT DO NOTHING` with `If-None-Match: *`. 0 rows → 409 `exists`. Then the UI opens the file live.
- **If-Match is mandatory** for existing files, otherwise **428**.
- **ETag** = `"sha256-<hex>"` of the current content. If there are steps after the last checkpoint, the server computes it from the current text in the `LiveDocCache`.
- **Conflicts (409)** now only exist for scripts and raw files. They do not occur in the editor, because live editing merges concurrent changes.

## Versions

Live steps are too fine-grained for a history. Versions come about at the **checkpoint** (see [Live editing](Live-editing.md#from-step-to-version-checkpoint)) and at every `PUT` of a raw file:

1. The server looks for the **open** change set of the space (`Kind = Edit`, `ClosedAt IS NULL`, `LastActivityAt` younger than 10 minutes).
2. If there is none, it creates one. In doing so it closes an expired one (`ClosedAt = LastActivityAt`). No separate job is needed for that.
3. If this change set already has a revision for the file, it is **replaced**. Otherwise a new one is added.
4. The authors of the steps go into `Authors`, `LastActivityAt = now()`.

Result: Ana and Cem write together on three pages for 40 minutes. This produces **one** change set with three revisions and two authors. The message is generated automatically ("Edited: Ablauf, Übersicht"). On export the first person becomes the author of the commit; the others appear as `Co-authored-by:` in the message.

## Publishing

![Replace](Storage/replace.viz)

- The package is read and checked completely **before** the transaction (see [Publishing](../Interfaces/Publishing-API.md)). Only database work happens inside the transaction.
- `SELECT … FROM "Spaces" WHERE "Id" = @space FOR UPDATE` serializes publications of the same space. Other spaces run in parallel.
- Only differences are written. A publication with one changed page creates one revision, not 500.
- The change set carries `SourceCommit`. That way the history of a repo space shows which commit a state comes from.

## Reading and exporting versions

| What | How |
|---|---|
| history of a page | `FileRevisions` by `(SpaceId, Path)`, newest first, with change set and author |
| history of a space | `ChangeSets` by `SpaceId`, newest first |
| a page in an earlier version | read the revision's blob (`?rev=<revisionId>`) |
| space at a point in time | per path the last revision up to then (`DISTINCT ON (Path) … ORDER BY Path, At DESC`) |
| restore | the UI reads the old version and sends the difference to the current text as a live step |
| **export as a Git repo** | the server first writes open checkpoints and then produces a `git fast-import` stream: one commit per change set, with author, co-authors, time and message. At the customer: `git init && git fast-import < export.fi`. No Git needed in the server. |
| switching to a customer repo | export, push into the repo, reconnect the space as a repo space |

## Previews and drafts

| | Preview (M8) | Draft (M9) |
|---|---|---|
| created by | `superdoc publish` from an MR pipeline (`--preview mr-42`) | a person clicks "Edit" in a repo space |
| slug | `retoure-api~mr-42` | `retoure-api~edit-<short-id>` |
| creation | like publishing | `INSERT INTO Files SELECT … FROM Files WHERE SpaceId = @base`. Copies only rows, no content. |
| permissions | like the base space | like the base space, only the owner writes |
| end of life | pipeline calls `DELETE /api/v1/previews/mr-42`, otherwise after 14 days | after merge/close of the MR or manually |
| comparison | `FULL JOIN` of both spaces' `Files` via `Path`, compare `BlobHash` | the same; this produces the changes for the MR |

## Cleanup

- A daily job (`BlobCleanupJob`) deletes **blobs** without a reference from `Files` or `FileRevisions`. Such blobs come from deleted previews, drafts and spaces. Blobs younger than one day stay, so that running transactions are not disturbed.
- **Outbox**: processed entries older than 7 days are deleted.
- **Steps** (`DocSteps`) up to the checkpoint are deleted after 24 hours. Only a browser that wants to catch up needs them longer.

## Sizes and limits

| Limit | Value (default) | Configuration |
|---|---|---|
| file in the editor | 2 MB | `Content:MaxFileBytes` |
| raw file (image) | 10 MB | `Content:MaxRawBytes` |
| package when publishing | 50 MB packed, 200 MB unpacked | `Publishing:MaxPackageBytes`, `MaxUnpackedBytes` |
| files per package | 5,000 | `Publishing:MaxFiles` |
| allowed extensions | `.md .viz .yaml .yml .json .css .svg .png .jpg .jpeg .gif .webp .txt` | `Publishing:AllowedExtensions` |
| editing session ends after | 10 min without a change in the space | `Content:EditSessionIdle` |
| checkpoint after pause / at the latest | 3 s / 30 s | `Live:CheckpointIdle`, `Live:CheckpointMax` |
| keep steps | 24 h after the checkpoint | `Live:StepRetention` |
| live: files per connection, people per file, size per `push` | 20, 50, 1 MB | `Live:MaxFilesPerConnection`, `Live:MaxPeoplePerFile`, `Live:MaxPushBytes` |

*Images up to 10 MB are no problem as `bytea`. If raw files get much larger, a blob store (file system or S3) goes behind `IBlobStore`. Tables and flows stay the same.*
