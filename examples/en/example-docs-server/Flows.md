# Flows

What happens in the server when someone does something. The picture shows the events at a glance, the subpages show for each flow who calls whom in which order.

![Overview](Flows/eventstorming.viz)

*Red notes = known weak spots. An invalid `layout.json` after simultaneous moving is repaired by the browser whose step caused it. Abandoned previews are deleted by the cleanup job after 14 days.*

| Flow | Trigger | Result | Page |
|---|---|---|---|
| Sign-in | person opens the server | cookie, person and groups synced | [Sign-in](Flows/Sign-in.md) |
| Publishing | pipeline after a merge or in an MR | new version of a repo or preview space | [Publishing](Flows/Publishing.md) |
| Editing | one or more people type in a page of a server space | steps reach everyone at once, revision after the checkpoint | [Editing](Flows/Editing.md) |
| Search | person types into the search | hits only from visible spaces | [Search](Flows/Search.md) |
| Change repo docs in the browser (M9) | person clicks "Edit" in a repo space | MR in GitLab or GitHub | [MR from the browser](Flows/MR-editing.md) |

## Background jobs

All jobs run in the same process as a `BackgroundService`. There is no scheduler like Quartz or Hangfire. Periodic jobs first take a `pg_try_advisory_lock` so that they run only once, even with a second instance later on. Editing sessions need no job: they are closed on the next write.

| Job | Module | Interval | Task |
|---|---|---|---|
| `OutboxWorker` | Common | immediately via `LISTEN`, otherwise every 5 s | fetch open `OutboxEvents` (`FOR UPDATE SKIP LOCKED`) and dispatch them to the handlers: index (`Pages`, `Links`), SSE, license counting |
| `CheckpointWorker` | Content | via `NOTIFY superdoc_live`, 3 s after the last step of a file, after 30 s at the latest, at startup | turn steps into blob, revision and `ContentChanged` |
| `PreviewCleanupJob` | Publishing | hourly | delete previews not published for 14 days |
| `StaleSpaceJob` | Publishing | daily | mark repo spaces not published for 90 days (hint in the tree) |
| `DraftStateJob` | Platform | every 10 min | query the status of open MRs, close merged and closed drafts |
| `AuditRetentionJob` | Audit | daily | delete entries older than 2 years |
| `LicenseCheckJob` | Licensing | daily | check expiry, count active editors, warn admins |
| `BlobCleanupJob` | Content | daily | delete unreferenced blobs, completed outbox entries older than 7 days and steps older than 24 h after the checkpoint |

Each job catches its own errors, writes them to the log and to a metric (`superdoc_job_failures_total{job}`) and carries on at the next interval. A job must never end the process.
