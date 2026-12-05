# Interfaces

The server has four groups of endpoints. All of them are in the OpenAPI description at `/openapi/v1.json`, readable at `/docs`.

| Group | Prefix | Who calls | Authentication | Page | Count |
|---|---|---|---|---|---|
| UI | `/api/…`, `/auth/…` | browser (Vue app) | cookie | [UI API](Interfaces/UI-API.md) | 22 |
| Administration and publishing | `/api/v1/…`, `/ci/…` | scripts, Terraform, CI, admin UI | bearer token or cookie | [Admin API](Interfaces/Admin-API.md), [Publishing](Interfaces/Publishing-API.md) | 41 + 5 |
| SCIM 2.0 | `/scim/v2/…` | identity provider | bearer (SCIM token) | [Admin API → SCIM](Interfaces/Admin-API.md#scim-20) | 12 |
| Operations | `/health/…`, `/metrics`, `/openapi`, `/docs` | monitoring, humans | none (internal) | [Operations](Operations.md) | 4 |

## Conventions

| Topic | Rule |
|---|---|
| Format | JSON, `camelCase`, times as ISO 8601 in UTC (`2027-03-01T09:15:00Z`) |
| Space in the path | **slug** (`retoure-api`), not the id. The admin API accepts both (`{idOrSlug}`). |
| File path | as query parameter `path=` (as in the POC), for raw files as path remainder `raw/{**path}` |
| Text content | `GET /file` returns `text/plain; charset=utf-8`, `PUT /file` accepts raw text. No JSON envelope, as in the POC. |
| Paging | `?limit=` (default 50, at most 200) and `?cursor=` (opaque). Response `{ items, nextCursor }` |
| Changes | `PATCH` with JSON Merge Patch (`application/merge-patch+json`) |
| Concurrency | files in the editor: live steps with a version over WebSocket, no conflicts. Files via API: `ETag` / `If-Match`. Spaces: `etag` in the JSON, `If-Match` on `PATCH` and `move` |
| Idempotency | `PUT` and `DELETE` are idempotent. `POST /api/v1/publish` detects duplicate uploads by the source commit. |
| Versioning | `/api/v1/` for the public API. The UI API is internal and changes with the UI. |
| Rate limits | search 10/s per person, publishing 30/min per token, sign-in 10/min per IP. Response 429 with `Retry-After`. |
| CSRF | cookie requests with `POST/PUT/PATCH/DELETE` need the header `X-SuperDoc: 1`. Bearer requests don't. |

## Errors

All errors are **ProblemDetails** (RFC 9457) with a fixed `type` that the UI evaluates:

```json
{
  "type": "https://superdoc.dev/problems/edit-conflict",
  "title": "The page has been changed in the meantime.",
  "status": 409,
  "detail": "Cem Yılmaz saved Architecture.md at 10:42.",
  "currentEtag": "\"sha256-9f2c…\"",
  "traceId": "00-4bf9…-01"
}
```

| `type` | Status | When |
|---|---|---|
| `invalid-path` | 400 | path invalid or outside the space |
| `validation` | 400 | input invalid, `errors` per field |
| `unauthenticated` | 401 | not signed in (browser: redirect only on `/auth/login`, API always 401) |
| `forbidden` | 403 | space visible, but role too low |
| `not-found` | 404 | doesn't exist **or** isn't visible. Both look the same. |
| `read-only-space` | 409 | writing to a repo or preview space |
| `edit-conflict` | 409 | If-Match doesn't match (only `PUT`, not in the live editor) |
| `exists` | 409 | target exists when renaming or creating |
| `precondition-required` | 428 | If-Match missing |
| `too-large` | 413 | file or package too large |
| `license` | 402 | feature not in the license or license expired (never when reading) |
| `rate-limited` | 429 | too many requests |

## Authentication methods

| Method | Header | Recognized by | For |
|---|---|---|---|
| Cookie | `Cookie: __Host-superdoc=…` | cookie present | browser |
| OIDC access token | `Authorization: Bearer eyJ…` | JWT, issuer = configured IdP | scripts with company login, Terraform |
| API token | `Authorization: Bearer sda_…` | prefix `sda_` | automation on behalf of a person |
| Publishing token | `Authorization: Bearer sdp_…` | prefix `sdp_` | CI: only publishing for one space |
| SCIM token | `Authorization: Bearer sds_…` | prefix `sds_` | identity provider, only `/scim/v2` |

A **policy scheme** (`AddPolicyScheme`) picks the matching handler based on header and prefix. The server's own tokens are checked by an `AuthenticationHandler` that looks up the token's SHA-256 in the database.

## What changes for the UI

The UI (`app/src/core/store.ts`) currently talks to `/api/files`, `/api/file` and so on. Little changes for the server:

1. Base URL per space: `/api/spaces/{space}` in front. In the POC a local space is simply called `local`.
2. **Live client in the store:** changes go as steps over `/api/live` instead of via `PUT`. `setText` compares line by line, undo only reverts your own changes. Details: [Live editing → In the browser](Architecture/Live-editing.md#in-the-browser).
3. Changes arrive via `/api/events` (SSE) instead of the Vite HMR channel.
4. New: space tree (`/api/nav`), search, backlinks, versions, sign-in, other people's cursors.
