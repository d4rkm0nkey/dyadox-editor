# Publishing

A pipeline sends a repo's docs folder. The server replaces the version of the repo space **as a whole**. What was deleted in the repo also disappears in the server.

![Flow](Publishing/flow.viz)

## Checks in order

![Checks](Publishing/checks.viz)

*All checks run before anything in the space is changed. A rejected package leaves only an entry in `Publications` with status `Rejected` and the reason.*

## Rules

| Rule | Implementation |
|---|---|
| One publish per space at a time | `SELECT … FOR UPDATE` on the space row. A second upload waits (`lock_timeout` 30 s), then 409 `busy`. |
| Older commit after a newer one (pipelines overtake each other) | `source.committedAt` older than the last published version on the same branch → 409 `outdated`, nothing written |
| Same commit twice | `Unchanged`, no new change set |
| Repo space doesn't exist yet | is **not** created automatically. An admin creates the space and generates the token. That way a repo cannot "occupy" a space. |
| Preview | `preview` set → create or replace space `slug~ref`, permissions from the base space |
| Links into other spaces | the server doesn't check them when publishing (it must not reveal to the token what exists). The index shows broken links later. |

## What the pipeline sees

```text
$ superdoc publish docs/ --server https://superdoc.firma.de --token $SUPERDOC_TOKEN
✔ 37 files checked, no broken links
✔ package of 412 kB uploaded
✔ retoure-api published: 2 new, 5 changed, 0 deleted
⚠ Group 'team-simz' from superdoc.yml does not exist.
→ https://superdoc.firma.de/s/retoure-api
```
