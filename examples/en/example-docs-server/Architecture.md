# Architecture

SuperDoc Server is **one process** in **one stateless Docker container** plus a **PostgreSQL database**. Everything that matters lives in PostgreSQL: permissions, content with all versions, index and search. Companies run PostgreSQL anyway, with their own backup and their own monitoring. That way the server fits into their operations.

## System context

![System context](Architecture/system-context.viz)

*Dashed = only with M9 (editing repo docs with an MR).*

## Containers

![Container](Architecture/container.viz)

*The server process and the outbox worker run in one container. The customer runs PostgreSQL (their own server, a managed service, or as a second container in the bundled Compose file).*

## Technology

| Area | Choice | Package |
|---|---|---|
| Runtime | .NET 11, ASP.NET Core, Minimal APIs | – |
| Database | PostgreSQL 16 or later, EF Core 11 | `Npgsql.EntityFrameworkCore.PostgreSQL` |
| Full text | `tsvector` with German stemming, `pg_trgm` for typos | (included in PostgreSQL) |
| Content and versions | own tables following the Git principle, export as a `git fast-import` stream | – |
| Live editing | ASP.NET Core WebSockets, steps in the `@codemirror/collab` format, line-based diff for `PUT` | built in, `DiffPlex` |
| Keys for cookies | Data Protection in the database | `Microsoft.AspNetCore.DataProtection.EntityFrameworkCore` |
| Reading Markdown (index, links) | Markdig, analysis only, no rendering | `Markdig` |
| YAML (`superdoc.yml`) | YamlDotNet | `YamlDotNet` |
| Unpacking packages | `System.Formats.Tar` + `GZipStream` | – |
| Sign-in | OIDC + cookie (BFF), JWT for scripts, own tokens | `Microsoft.AspNetCore.Authentication.OpenIdConnect`, `…JwtBearer` |
| API description | OpenAPI from the code, UI with Scalar | `Microsoft.AspNetCore.OpenApi`, `Scalar.AspNetCore` |
| Validation | built-in validation for Minimal APIs (`AddValidation`) | – |
| Cache | `HybridCache`, in memory only | `Microsoft.Extensions.Caching.Hybrid` |
| Background | `BackgroundService`, outbox with `LISTEN/NOTIFY` | – |
| License check | ECDSA P-256, public key in the code | `System.Security.Cryptography` |
| Observability | OpenTelemetry (traces, metrics), health checks, JSON logs | `OpenTelemetry.Extensions.Hosting` |
| Tests | xUnit v3, `WebApplicationFactory`, real PostgreSQL via Testcontainers | `Microsoft.AspNetCore.Mvc.Testing`, `Testcontainers.PostgreSql` |

<card title=".NET 11 is STS" tone="warning">
.NET 11 has short-term support (STS). On-prem customers ask for LTS. **.NET 12 (LTS) ships in November 2027**, which fits the server beta (E4, Dec 2027). Plan: develop with .NET 11, ship Server 1.0 on .NET 12. So no preview features, and the upgrade is planned as a step of its own.
</card>

## Principles

1. **The core stays in the browser.** Parser, renderer, components and editors are `@superdoc/core` (TypeScript). The server renders nothing. It stores source files, checks permissions, indexes and searches.
2. **Same contract as locally.** The file endpoints look like those in the POC (`/api/files`, `/api/file`, `/api/rename` …), only with the space in front. The UI swaps the base URL.
3. **One place for permissions.** Every access to content goes through `IAccessResolver`. There is no second way to the files.
4. **What is not visible does not exist.** Without read permission the server answers 404, never 403. Exception: whoever may read but not write gets 403 when writing.
5. **Text is the source.** Index and search can be rebuilt from `Files` at any time. They are a cache, not a source.
6. **One transaction per change.** Content, version and the job for index and SSE (outbox) are written together. Every live step is in the database immediately, too. There is no state outside the database, only caches.
7. **No outbound connections** except to the identity provider and, with M9, to the Git platform. No telemetry; the license is checked offline.

## Decisions

| Question | Chosen | Rejected | Why |
|---|---|---|---|
| Split | modular monolith | microservices | one person, on-prem, one container. Modules can be separated later. |
| Database | PostgreSQL, only that | SQLite; both in parallel | customers already run PostgreSQL (DBA, backup, monitoring), safe in Kubernetes, German stemming, no single-writer limit, needed for the hosted version and the cloud. Two databases would mean double the testing effort for one person. |
| Full text | PostgreSQL `tsvector` + `pg_trgm` | SQLite FTS5, Elasticsearch, Lucene.NET | built in, transactional with the content, finds „Gutschriften“ (credit notes) for „Gutschrift“ (credit note) |
| Content | tables following the Git principle: blobs, files, revisions, change sets | folder per space + Git repo next to it | one transaction instead of three stores, no locks, backup, folder swapping or auto-commit worker. See [Storage](Architecture/Storage.md#why-not-folders-and-git). |
| Git | export format only (`git fast-import`) | LibGit2Sharp as storage | no native library, export stays possible without detours |
| Events | outbox table + `LISTEN/NOTIFY` | in-process channel | not lost after a crash, also works with several instances later |
| Web layer | Minimal APIs with `MapGroup` | MVC controllers | less code, endpoint filters for permissions, OpenAPI built in |
| Handlers | classes with a `Handle` method, injected directly | MediatR or similar | less magic, MediatR is commercial by now |
| ORM | EF Core, raw SQL only for search and comparison | Dapper only | migrations and queries without manual work |
| Browser sign-in | BFF: cookie, tokens stay in the server | token in the browser (SPA + PKCE) | no tokens in JavaScript, simple sign-out |
| Permissions | computed in memory, cache with a version counter | table with precomputed permissions | small amount of data, logic in one place, immediately consistent |
| Events to the browser | Server-Sent Events | SignalR | the POC already uses SSE, only server → browser needed |
| Concurrent editing | live, central order following the `@codemirror/collab` method | ETag and 409; lock; CRDT with Yjs (`YDotNet` or Hocuspocus) | like Google Docs, but pure .NET without a native library or a second service. The server never transforms, it only checks versions. See [Live editing](Architecture/Live-editing.md#why-this-method). |
| Live transport | raw WebSockets | SignalR | small protocol of our own, no second message format and no client library. Distribution via `NOTIFY`, no Redis backplane needed. |
| Scaling | one instance in 1.0, but built stateless | several instances right away | One instance is enough for company docs. Because everything lives in PostgreSQL and events run via `NOTIFY`, a second instance later is only configuration and tests. |
| IDs | `Guid.CreateVersion7()` internally, slug externally | integer IDs | sortable, not guessable. Slugs stay the same when moving. |

## Deliberately not included

- Rendering in the server. The static build (`superdoc build`) remains a CLI tool.
- Comments. The role "comment" already exists; the feature comes with SuperDoc Cloud.
- Working offline for longer. Live editing catches up after short interruptions (up to 24 hours); real offline work comes with SuperDoc Cloud.
- Permissions per page (see [Permissions](Architecture/Permissions.md)).
- Several instances behind a load balancer (prepared, but not tested and not supported).
- `git clone` and `git push` directly on server spaces.
