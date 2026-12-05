# Live editing

Several people edit the same page at the same time, as in Confluence or Google Docs. Each of them sees the others' changes within a fraction of a second, along with their cursors. This applies to text files in server spaces and drafts (`.md`, `.viz`, `.json`, `.yaml`, `.css`). Raw files such as images are still replaced as a whole (see [Storage](Storage.md#writing-in-a-server-space)).

## Principle: the server sets the order

The method comes from `@codemirror/collab` (operational transformation with a central authority). The UI already uses CodeMirror 6.

1. Every text file has a **version**, a counter. Every change is a **step**: a CodeMirror `ChangeSet` as JSON.
2. The browser sends its not yet confirmed steps together with the version they are based on.
3. If the version matches the state in the server, the server accepts the steps, assigns the next version numbers and distributes them to all browsers that have the file open, including the sender.
4. If it does not match, because someone was faster, the server rejects them. The browser receives the other steps anyway, moves its own on top of them (`rebase`) and sends them again.

**The server never transforms.** It only compares versions, applies steps to text and stores. The difficult logic, moving steps over each other, lives in the browser in `@codemirror/state`. It is proven and is not rebuilt. The server part is a few hundred lines of C#.

![Flow](Live-editing/flow.viz)

## Why this method

| Approach | Assessment |
|---|---|
| ETag and 409 (first draft) | simple, but two people in the same page get in each other's way. The second one has to decide whose version wins. That is not enough for business departments writing a process together. |
| "Being edited" lock | blocks others, locks stay stuck after a tab is closed |
| CRDT with Yjs | strong offline and without a central order. In .NET, however, only via `YDotNet` (native Rust library `yrs` via FFI) or a second service in Node (Hocuspocus). Without one of these the server would only see binary updates, not the text that search, versions and export need. Documents grow through tombstones. |
| **Central order (chosen)** | The server has the last word anyway (permissions, versions). Pure .NET, text stays text, steps are readable JSON. Drawback: without a connection there is no confirmation. For a server in the company network that is no problem; the browser catches up after short interruptions. |

For SuperDoc Cloud, Yjs remains the plan, because offline and mobile apps matter there. Both approaches only edit the Markdown text, so they fit together.

## Building blocks

| Building block | Where | Task |
|---|---|---|
| `DocSteps` | PostgreSQL | steps, key `(FileId, Version)` |
| `Files.HeadVersion` | PostgreSQL | latest version. `UPDATE … WHERE HeadVersion = @v` is the entire ordering logic. |
| `Files.BlobHash`, `Files.CheckpointVersion` | PostgreSQL | whole text as a blob, valid for this version |
| `LiveEndpoint`, `LiveHub` | Content module | WebSocket connections, subscriptions per file, presence, `LISTEN superdoc_live` |
| `LiveDocCache` | Content module, in memory | current text and version per open file. Checking and reading thus do not have to replay steps. A cache, not a source. |
| `TextChanges` | Content module | apply a step to text, compute a step from two texts |
| `CheckpointWorker` | Content module, background | after a pause, writes the text as a blob and the revision |
| Live client | UI, `store.ts` | one `EditorState` without a view, with `collab()`, per open file |

Tables: [Data model → Content](Data-model.md#content).

## Accepting steps

```sql
BEGIN;
-- 1. Order: only those building on the latest state get through.
UPDATE "Files" SET "HeadVersion" = @v + @n, "UpdatedAt" = now(), "UpdatedBy" = @user
WHERE "Id" = @file AND "HeadVersion" = @v;
-- 0 rows → ROLLBACK, answer "behind". Not an error, but the normal case when typing concurrently.

-- 2. Store steps
INSERT INTO "DocSteps" ("FileId", "Version", "ClientId", "UserId", "Changes", "At")
SELECT @file, @v + s.ord, @client, @user, s.changes, now()
FROM unnest(@changes::jsonb[]) WITH ORDINALITY AS s(changes, ord);

-- 3. Wake up all instances. NOTIFY only goes out on COMMIT.
SELECT pg_notify('superdoc_live', @file::text || ':' || (@v + @n));
COMMIT;
```

- The `UPDATE` locks the file's row until the commit. Steps for the same file thus run one after the other, other files in parallel. It is the same pattern as with the ETag in [Storage](Storage.md#writing-in-a-server-space).
- **Before the transaction** the server checks with the `LiveDocCache`: the role is at least edit, the license allows writing, every step fits the length of the text, and the text does not grow larger than `Content:MaxFileBytes`. An invalid step results in an `error` message; the connection stays open.
- **Distribution always goes via `NOTIFY`**, even within the same instance. The `LiveHub` reads new steps (`WHERE "FileId" = @f AND "Version" > @known`) and sends them to all subscriptions of the file. That way the server behaves the same with one or several instances.
- A browser has at most one `push` open at a time. Fast typists therefore send several steps in one `push`.

## Applying steps in the server

CodeMirror describes a change (`ChangeSet.toJSON()`) as a list. A number means "keep this many characters unchanged". An array `[deleted, …inserted lines]` means "delete this many characters, then insert these lines".

```json
[12, [0, "new word "], 340, [5], 18]
```

This means: keep 12 characters, insert "new word ", keep 340, delete 5, keep 18. So the old text had 375 characters. Lengths count in UTF-16 units, exactly like `string` in .NET. Positions match without conversion.

```csharp
public static class TextChanges
{
    /// Applies a CodeMirror ChangeSet (toJSON) to the text.
    public static string Apply(string doc, JsonElement changes)
    {
        if (changes.ValueKind != JsonValueKind.Array) throw new InvalidStepException();
        var sb = new StringBuilder(doc.Length + 64);
        var pos = 0;
        foreach (var part in changes.EnumerateArray())
        {
            if (part.ValueKind == JsonValueKind.Number)                    // keep unchanged
            {
                var len = part.GetInt32();
                if (len < 0 || pos + len > doc.Length) throw new InvalidStepException();
                sb.Append(doc, pos, len);
                pos += len;
                continue;
            }
            if (part.ValueKind != JsonValueKind.Array || part.GetArrayLength() == 0)
                throw new InvalidStepException();
            var del = part[0].GetInt32();                                   // delete …
            if (del < 0 || pos + del > doc.Length) throw new InvalidStepException();
            pos += del;
            for (var i = 1; i < part.GetArrayLength(); i++)                 // … and insert lines
            {
                if (i > 1) sb.Append('\n');
                sb.Append(part[i].GetString() ?? throw new InvalidStepException());
            }
        }
        if (pos != doc.Length) throw new InvalidStepException();            // step does not fit the text
        return sb.ToString();
    }

    /// Step from old and new text, for PUT. Line-based Myers diff, so that only changed
    /// lines are replaced and concurrent live changes stay in place.
    public static JsonArray Diff(string oldText, string newText) => …;
}
```

- **Line endings:** CodeMirror counts every line break as one character. Live texts therefore always have `\n`. If a file has `\r\n`, the server writes it normalized as a new checkpoint when it is first opened.
- **Tests:** A small Node script uses `@codemirror/state` to generate random changes and stores text before, `toJSON()` and text after as test files. The C# test checks that `Apply` gives the same result for all cases. That keeps the format tied to CodeMirror, even if the library changes.

## From step to version (checkpoint)

Steps are very small, often only a few characters. Reading without a live connection, search, history and export need whole texts. The `CheckpointWorker` turns steps into blobs and revisions.

![Checkpoint](Live-editing/checkpoint.viz)

| Rule | Value | Configuration |
|---|---|---|
| checkpoint after a pause | 3 s without a new step in the file | `Live:CheckpointIdle` |
| at the latest | every 30 s while typing continues | `Live:CheckpointMax` |
| immediately | when the last person closes the file, before renaming, deleting, export and submitting a draft | – |
| after a crash | at startup for all files with `HeadVersion > CheckpointVersion` | – |

Then, in one transaction:

1. Text = blob of the last checkpoint plus all steps after it, usually straight from the `LiveDocCache`.
2. `INSERT INTO "Blobs" … ON CONFLICT DO NOTHING`.
3. `UPDATE "Files" SET "BlobHash" = @h, "CheckpointVersion" = @head WHERE "Id" = @file AND "CheckpointVersion" < @head`.
4. Replace or create the revision in the open change set of the space, add the authors of the steps to `Authors` (see [Storage → Versions](Storage.md#versions)).
5. `ContentChanged` into the outbox, so that index, backlinks, SSE and license counting follow.

A `pg_try_advisory_xact_lock` per file prevents two instances from writing the same checkpoint.

**Reading is always up to date.** `GET /file` returns the checkpoint plus all steps after it. Only search, backlinks and history can lag up to 30 seconds behind.

**Cleanup:** Steps up to the checkpoint are kept for 24 hours (`Live:StepRetention`). That way a browser can catch up after an interruption. After that the `BlobCleanupJob` deletes them. History does not need them; it consists of revisions.

## Protocol

One WebSocket connection per browser tab: `GET /api/live` ([endpoint 20](../Interfaces/UI-API.md#search-events-and-live-editing)). Messages are JSON in text frames, each with the field `t` for the type.

**Browser → server**

| `t` | Fields | Meaning |
|---|---|---|
| `open` | `space`, `path`, `since?` | subscribe to a file. Without `since` the whole text comes, with `since` the steps after this version (reconnect). |
| `push` | `file`, `version`, `steps: [changes]` | own steps based on `version` |
| `cursor` | `file`, `ranges: [{ anchor, head }]` | own selection. The browser sends at most 5 per second. |
| `close` | `file` | end subscription |

**Server → browser**

| `t` | Fields | Meaning |
|---|---|---|
| `hello` | `clientId` | right after connecting. This is how the browser recognizes its own steps. |
| `opened` | `file`, `version`, `text?`, `canEdit` | initial state, or with `since` only the version |
| `steps` | `file`, `from`, `steps: [{ changes, clientId, user }]` | new steps, the first has version `from`. The browser's own steps are included. |
| `behind` | `file`, `version` | `push` rejected because someone was faster. The missing steps come as `steps`. |
| `presence` | `file`, `people: [{ user, name, color, ranges }]` | who has the file open, with cursor |
| `moved` | `file`, `path` | file was renamed. The subscription stays, because `FileId` stays the same. |
| `closed` | `file`, `reason` | `deleted`, `access`, `too-far-behind` |
| `error` | `code`, `file?` | e.g. `invalid-step`, `too-large`, `license`, `not-found` |

```text
← {"t":"hello","clientId":"k3x9"}
→ {"t":"open","space":"retoure","path":"Ablauf.md"}
← {"t":"opened","file":"0193b0c4-…","version":41,"text":"# Ablauf\n…","canEdit":true}
→ {"t":"push","file":"0193b0c4-…","version":41,"steps":[[9,[0,"Retouren"],120]]}
← {"t":"steps","file":"0193b0c4-…","from":42,"steps":[{"changes":[9,[0,"Retouren"],120],"clientId":"k3x9","user":"ana"}]}
```

Rules:

- **Authentication** via cookie on the upgrade, as with REST. In addition the server checks the `Origin` header against `PublicUrl` and otherwise answers 403. Browsers send cookies even when a foreign page opens the WebSocket connection (cross-site WebSocket hijacking). SameSite and the CSRF header do not protect here.
- **Permissions:** `open` needs read, `push` needs edit. Whoever may only read still sees changes live. If `AccessVersion` changes, the hub rechecks all subscriptions and sends `closed` with `access` if needed. Without read permission, `open` answers with `error` `not-found`, like the 404 rule for REST.
- **Keep-alive:** WebSocket ping every 25 s (`KeepAliveInterval`), so that proxies do not close the connection.
- **Limits:** at most 20 files per connection, 50 people per file, 1 MB per `push`.
- **Reconnect:** The browser sends `open` with `since` = last confirmed version and then its unconfirmed steps. If the necessary steps have already been cleaned up (older than 24 hours), `closed` with `too-far-behind` comes. The UI then reloads and offers its own unsent changes as a diff to apply.

## In the browser

- For each open file, `store.ts` holds an `EditorState` without a view, with `collab({ startVersion, clientID })` from `@codemirror/collab` (new dependency). All editors already change text only via `setText` and `replaceRange`. These two functions become transactions on this state.
- **`setText` needs a finer diff.** Today it turns prefix and suffix into **one** range. If a visual editor changes two places far apart, the step would replace everything in between, and a concurrent foreign change there would land in the wrong place. So `setText` will compare line by line (Myers diff) and produce several small ranges.
- `sendableUpdates(state)` returns what to send. Incoming `steps` go through `receiveUpdates(state, updates)`. That confirms the own steps and moves the foreign ones. Then the store calls `notify(path)` as today; preview and visual editors redraw.
- **Undo:** The current undo in the store remembers whole texts and would also revert foreign changes. It is switched to `history()` from `@codemirror/commands` on the state without a view. That reverts only own changes and moves them over foreign ones. This is the biggest change in the UI.
- **No more saving.** The editor no longer sends `PUT`; every confirmed step is saved. The indicator "saved" means "no unconfirmed steps"; it shows "not connected" when the connection drops.
- **Other people:** In the Markdown editor a CodeMirror extension shows foreign cursors and selections with names. Visual editors show at the top who currently has the file open.

## Visual editors and layout.json

- Graph, board and timeline editors write minimal text changes. If two people change different nodes, they change different lines. That merges without further ado.
- If both change the same node, the later change wins, as in text.
- The UI writes `layout.json` with `JSON.stringify(…, null, 2)`, so every value on a line of its own. Concurrently moving different nodes hits different lines.
- If the JSON is invalid after merging after all (e.g. a node deleted while someone else moves it), **only the browser whose step made it invalid** repairs it: last valid state plus its own positions, written as another step. Because exactly one browser is responsible, not all of them repair at the same time.
- Diagram texts may be invalid in between, as when typing alone. The preview then shows the error as today.

## Cases

| Case | Behavior |
|---|---|
| two people type in the same paragraph | both changes remain, the server sets the order |
| network gone for two minutes | keep typing, notice "not connected", catch up and send on reconnect |
| network gone for over 24 hours, or server restored from a backup | `too-far-behind`, offer own changes as a diff |
| page is deleted while others type | `closed` with `deleted`, the text stays for copying |
| page is renamed | `moved`, the UI follows, nothing is lost |
| server restarts | steps are in the database, the worker catches up on the checkpoint, browsers reconnect with `since` |
| script writes via `PUT` with a matching ETag | becomes a step with `clientId = "api"`, live browsers see it immediately |
| restore an old version | The UI sends the difference to the current text as a step. Everyone sees it immediately, undo works. |
| license expired | `push` → `error` `license`. Reading and following along continue. |

## Load

A `push` is a short transaction (1–3 ms). Because only one `push` per browser is in flight, even fast typing produces at most about 10 per second and person. 50 people typing at the same time thus produce fewer than 500 small transactions per second, little for PostgreSQL. A step is usually under 100 bytes and is deleted after 24 hours.
