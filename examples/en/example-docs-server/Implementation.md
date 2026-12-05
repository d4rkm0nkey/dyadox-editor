# Implementation

Eleven steps. After **every** step the server runs, and an acceptance test shows that the step is done. The times follow stages E3–E5 of the roadmap (part-time, rough). Starting earlier moves everything forward. The order stays.

![Schedule](Implementation/schedule.viz)

How to actually begin step S1: [Getting started](Implementation/Getting-started.md).

## The steps

| Step | Content | Endpoints | Done when … |
|---|---|---|---|
| **S1 Scaffold** | solution and projects, `Program.cs` with modules as empty shells, `AppDbContext` with Npgsql, first migration, migrations at startup under an advisory lock, `SpacePath`, ProblemDetails, health, OpenAPI, SPA from `wwwroot`, Dockerfile, Compose with PostgreSQL and Keycloak, Testcontainers, CI | `/health/*`, `/openapi`, `/docs`, SPA | `docker compose up` starts, `/health/ready` is green, the UI loads (still without data) |
| **S2 Sign-in** | OIDC + cookie, `ICurrentUser`, people and groups from claims, admin group, development mode, keyboard shortcuts | UI 1–5, admin 17–21 | sign-in with Keycloak (docker-compose for development), `/api/me` shows groups, signing out also ends the IdP session |
| **S3 Spaces and content** | `Spaces`, tree, creating server spaces, `DbContentStore` (blobs, files, revisions, editing sessions, ETag, If-Match), outbox with `LISTEN/NOTIFY`, SSE hub, switch the UI to `/api/spaces/{space}` | UI 6, 8–14, 19; admin 1–4, 6–8 | the UI edits a server space just like it does locally today (still with `PUT`), two browsers see each other's changes in the tree, a conflict results in 409 |
| **S4 Permissions** | `RoleAssignments`, `AccessSnapshot`, `AccessResolver`, `RequireSpaceRole`, 404 rule, visibility in the tree and in SSE, moving with preview | admin 5, 13–16, 20 | all rows of the [permission tests](Architecture/Permissions.md#permission-tests-mandatory-before-every-release) except search are green, architecture test "every endpoint has permissions" is green |
| **S5 Publishing** | repo spaces, publishing token, `PackageReader` (in memory), `ReplaceAllAsync` in one transaction, `superdoc.yml`, policies, CI template, CLI command `superdoc publish` (Node) | admin 9, 10, 12, 28–30; publishing 42, 43, 45, 46 | three repos publish from GitLab CI, "Edit in repo" leads to the right file, zip slip and symlink packages are rejected |
| **S6 Index and search** | `IndexWorker`, `MarkdownExtractor` (Markdig), `Pages` with a generated `tsvector` column, `pg_trgm`, search with permission filter, suggestions while typing, backlinks, `space:` links, reindex | UI 7, 16, 18; admin 38 | **Acceptance M7 (search):** the search finds content from all three repos; a person without permissions on `Engineering` sees neither pages nor hits there |
| **S7 Admin API and audit** | groups via API, API tokens, audit log with query, system info, OpenAPI fully described, admin pages in the UI | admin 22–27, 31–34, 37 | a script creates space, group, role and token using only the API; every change is in the audit |
| **S8 License and delivery** | `LicenseVerifier`, counting editors, states, signing tool (its own small console program, not in the image), signing the image, offline installation guide, backup command | admin 35, 36 | installation following the guide without internet on a fresh VM, an expired license blocks writing, not reading. **M7 done.** |
| **S9 Live editing** | `DocSteps`, `HeadVersion` and `CheckpointVersion`, `TextChanges` with test cases from `@codemirror/state`, WebSocket `/api/live` with origin check, `LiveHub` via `NOTIFY`, presence, `CheckpointWorker`, change sets with several authors, `PUT` as a step. UI: live client in the store, line-based diff in `setText`, undo only for your own changes, other people's cursors. | UI 20 | two browsers type in the same paragraph at the same time and see the same text after less than 150 ms. A third browser is offline for two minutes and catches up without loss. The convergence test is green. |
| **S10 Versions, preview, SCIM** | history per page and space, old versions, export as a `git fast-import` stream, blob cleanup, preview spaces, comparison, cleanup jobs, SCIM 2.0, GitLab wiki import as an example pipeline | UI 15, 17; admin 11; publishing 44; SCIM 1–12 | **Acceptance M8:** a business department maintains its space in the browser, two people at once in the same page, with versions; a reviewer sees the new node in the C4 diagram in the visual diff; Entra ID deactivates a person via SCIM |
| **S11 Drafts and MR** | drafts as a space kind, `IGitPlatform` for GitLab, then GitHub, platform connection per space, `DraftStateJob` | UI 21, 22; admin 39–41 | **Acceptance M9:** a person without Git knowledge changes a page of a repo space in the browser, and an MR with her as the author is created from it |

## Order within a step

The same order for every feature, so that nothing is forgotten:

1. **Test first** for the acceptance case (API test with `WebApplicationFactory`).
2. Table and migration (`dotnet ef migrations add S3_Spaces`).
3. Domain logic as a plain class without ASP.NET (e.g. `AccessSnapshot`), with unit tests.
4. Handler: loads, calls the domain logic, saves, publishes events.
5. Endpoint: route, `RequireSpaceRole`, validation, `TypedResults`, OpenAPI description.
6. Audit entry if permissions, spaces or tokens are affected.
7. Metric and log line if it is a background path.

## Tests

| Kind | Tool | What | Share |
|---|---|---|---|
| Unit | xUnit v3 | `SpacePath`, `AccessSnapshot`, FTS translator, `MarkdownExtractor`, `LinkResolver`, `LicenseVerifier`, `superdoc.yml` | many, fast |
| API | `WebApplicationFactory`, one PostgreSQL container per test run (Testcontainers), one database per test class from a migrated template (`CREATE DATABASE … TEMPLATE`), test sign-in via header | every endpoint: success, 401, 403/404, validation | main part |
| Security | own class `Security/` | permission matrix, path escapes, zip slip, symlinks, SVG headers, CSRF header, token revocation | required before release |
| Convergence | Node script with `@codemirror/collab` simulates three browsers with random changes, delays and disconnects against the real server. At the end all have the same text, and it equals the checkpoint. | live editing must never lose text | before every release |
| Export | test creates change sets, exports, imports with `git fast-import` and compares version and history | export is a promise to customers | few |
| Architecture | reflection over `EndpointDataSource` and assembly | every endpoint has a permission declaration; modules don't access other modules' `internal` types | few |
| End to end | Playwright against `docker compose` with PostgreSQL and Keycloak | sign in, edit a page, publish via CLI, search | few, nightly |
| Load | k6 | reading, search, publishing against the targets from [Operations](Operations.md) | before beta and 1.0 |

Test sign-in: a `TestAuthHandler` reads `X-Test-User: ben; groups=customer-service` and is only registered in the test factory. That way all people from the permissions example can be checked without an IdP.

## Definition of Done (per step)

- Acceptance test green, all previous tests green.
- OpenAPI describes new endpoints with an example and errors.
- Permission matrix extended with the new endpoints.
- These docs updated: endpoint table, data model, flow. The docs are published with the server via `superdoc publish`. The server documents itself.
- Docker image builds and starts with an empty database and with the database of the previous step (migration).

## Risks

| Risk | Impact | Countermeasure |
|---|---|---|
| Database grows through revisions and blobs | space, slower backup | deduplication via hash, revisions per session instead of per save, blob cleanup, metric `superdoc_blobs_bytes`. Later, optionally: thin out old revisions. |
| Live sync diverges (browsers have different texts) | text is lost, trust is gone | the server never transforms, the logic comes from `@codemirror/state`. Convergence test, test cases for `TextChanges` from CodeMirror, `opened` delivers the server's version on every reload. |
| Reworking undo and `setText` in the UI is bigger than expected | S9 takes longer | at first only the Markdown editor goes live, visual editors meanwhile show a notice "being edited by Ana right now" |
| A permission bug exposes confidential content | trust gone, customer gone | one place (`AccessResolver`), 404 rule, architecture test, permission matrix, security review before 1.0 |
| Customer has no PostgreSQL or may not create an extension | installation gets stuck | bundled Compose file, guide "create the `pg_trgm` extension beforehand", startup check with a clear message |
| Outbox backs up (index lags behind) | search shows an old version | metrics `outbox_pending` and `outbox_lag_seconds`, keep index work per path small. Measure load in S8. |
| UI and server drift apart | errors only show up at the customer | end-to-end tests, UI in the same image, shared version number |
| Too much at once (one person, part-time) | nothing gets finished | strict order of steps, M8 and M9 only after design partner feedback |
| IdPs deliver groups differently (IDs, overage with Entra ID) | permissions are wrong | `GroupNameMap`, SCIM as the clean way, guide per IdP |
| .NET 11 reaches end of support during the beta | customers ask about support | upgrade to .NET 12 LTS firmly planned (Dec 2027) |

## Open decisions

| Question | Proposal | By |
|---|---|---|
| One repo for UI and server, or two? | one repo, folders `app/` and `server/`, shared version | S1 |
| License of the server code | closed (see roadmap), core Apache 2.0 | S1 |
| Comments in the server instead of only in the cloud? | no, the role is prepared. With live editing they become easier, though: anchors can be moved along with the steps. | after E4 |
| Put SSE into the WebSocket connection (one connection per tab) | only once two connections per tab get in the way | after 1.0 |
| Read-only Git mirror for server spaces (`git clone` from the server) | only once customers ask for it; generated from the change sets like the export | after 1.0 |
| Several instances (high availability) | not before 1.0. Prepared: no state in the container, outbox with `NOTIFY`, advisory locks. Missing: cache invalidation via `NOTIFY`, tests with two instances. | after 1.0 |
| GitLab groups as a group source (adapter) | only on request | after 1.0 |
