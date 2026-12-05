# SuperDoc Server in .NET

Architecture and implementation design for the backend of **SuperDoc Server** (phase 2, milestones M7–M9), hand-written in **.NET 11**. The documentation is also an example of SuperDoc: it describes the server the way every company will later describe its own services.

Goal of this documentation: anyone who reads it from top to bottom can **program the service step by step**. It defines modules, data model, endpoints, flows, operations and the order of implementation. A human writes the code; the design lives here.

<columns>
  <kpi label="Services in operation" value="2" note="stateless server container + PostgreSQL"></kpi>
  <kpi label="Modules" value="11" note="modular monolith"></kpi>
  <kpi label="Endpoints" value="84" note="UI 22 · admin 46 · SCIM 12 · operations 4"></kpi>
  <kpi label="Implementation steps" value="11" note="S1–S11, each with an acceptance test"></kpi>
</columns>

## The essentials in one picture

![Container](Architecture/container.viz)

## Key decisions

| # | Decision | Short reason |
|---|---|---|
| 1 | **Modular monolith** in one process | on-prem: one stateless Docker image. No distributed failures. |
| 2 | **PostgreSQL** as the only database | customers run it anyway, German full-text search, path to a hosted version and high availability |
| 3 | **Content in the database** following the Git principle (blobs, revisions, change sets), Git only as an export format | writes, versions and index in one transaction, backup = database backup |
| 4 | **Push instead of pull**: repos publish via `superdoc publish` | the server needs no access to the Git platform |
| 5 | **Permissions only per space**, computed in memory | one place checks everything: UI, API, search, SSE, backlinks |
| 6 | **BFF with cookie** for the browser, tokens for scripts | no tokens in the browser, keep CSRF small |
| 7 | **Minimal APIs** and modules as folders, no mediator library | little ceremony for one person |
| 8 | **What is not visible does not exist** (404 instead of 403) | titles and existence of other spaces are never revealed |
| 9 | **Live editing with a central order**: steps from CodeMirror, the server only checks the version | several people in one page like in Google Docs, without a CRDT library in the server |

Reasons and rejected alternatives: [Architecture → Decisions](Architecture.md#decisions).

## Where do I find what?

| Page | Content |
|---|---|
| [Architecture](Architecture.md) | system context, containers, technology, decisions |
| [Modules](Architecture/Modules.md) | the 11 modules, dependencies, project structure, interfaces in code |
| [Data model](Architecture/Data-model.md) | tables, relationships, indexes, PostgreSQL setup |
| [Permissions](Architecture/Permissions.md) | roles, inheritance, algorithm, example, test matrix |
| [Storage](Architecture/Storage.md) | content following the Git principle in PostgreSQL, writing, conflicts, versions, export |
| [Live editing](Architecture/Live-editing.md) | several people in one page: method, protocol, checkpoints, changes in the browser |
| [Interfaces](Interfaces.md) | conventions, errors, authentication, all endpoints |
| [Flows](Flows.md) | sign-in, publishing, editing, search, MR from the browser |
| [Operations](Operations.md) | Docker, configuration, backup, updates, monitoring, security |
| [Implementation](Implementation.md) | steps S1–S11, tests, definition of done, risks |

<card title="Where the requirements come from" tone="info">
Planning documents in the SuperDoc project: `docs/16-server.md` (server concept), `docs/13-produktrichtung.md`, milestones M7–M9 in `docs/06-roadmap.md` and stages E3–E5 in `docs/15-roadmap-phase-1-2.md`. The REST interface of the UI follows today's POC API in `app/server/docsApi.ts`.
</card>
