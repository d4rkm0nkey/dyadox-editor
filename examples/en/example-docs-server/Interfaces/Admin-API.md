# Admin API

Public, versioned API under `/api/v1`. The same permissions as in the UI. It lets you manage spaces and permissions by script or Terraform. The admin UI uses the same endpoints (with a cookie).

`{id}` takes the space id or the slug.

## Spaces

| # | Method | Path | Role | Request → response | Step |
|---|---|---|---|---|---|
| 1 | GET | `/api/v1/spaces?parent=&kind=&archived=` | visible | list of `SpaceDto` | S3 |
| 2 | POST | `/api/v1/spaces` | Manage on the parent space, system admin for the root | `{ slug, name, parent?, visibility, inheritRoles }` → 201 `SpaceDto` | S3 |
| 3 | GET | `/api/v1/spaces/{id}` | Read | `SpaceDto` with `etag` | S3 |
| 4 | PATCH | `/api/v1/spaces/{id}` | Manage | `{ name?, visibility?, inheritRoles? }`, `If-Match` | S3 |
| 5 | POST | `/api/v1/spaces/{id}/move?dryRun=true` | Manage on space and target | `{ newParent }` → `AccessDiff` (with `dryRun`) or 200 | S4 |
| 6 | POST | `/api/v1/spaces/{id}/archive` | Manage | – | S3 |
| 7 | POST | `/api/v1/spaces/{id}/restore` | Manage | – | S3 |
| 8 | DELETE | `/api/v1/spaces/{id}` | system admin; draft: owner | only archived spaces, previews and drafts. Deletes files, versions, index; the cleanup job removes the blobs. | S3 |
| 9 | GET | `/api/v1/spaces/{id}/policy` | Manage | `SpacePolicyDto` | S5 |
| 10 | PUT | `/api/v1/spaces/{id}/policy` | system admin | `{ neverInternal, allowedParent, acceptRepoProposals }` | S5 |
| 11 | GET | `/api/v1/spaces/{id}/export` | Manage | `git fast-import` stream (`application/octet-stream`, `retoure-technik.fi`): one commit per change set | S10 |
| 12 | GET | `/api/v1/spaces/{id}/publications` | Read | `[{ id, sourceCommit, branch, status, at, files }]` | S5 |

```json
// SpaceDto
{
  "id": "0193a1c2-7d4e-7b1a-9f00-3c2b8e1f4a77",
  "slug": "retoure-technik",
  "name": "Engineering",
  "kind": "Server",
  "parent": "retoure",
  "path": ["retoure", "retoure-technik"],
  "visibility": "Restricted",
  "effectiveVisibility": "Restricted",
  "inheritRoles": true,
  "archivedAt": null,
  "lastPublishedAt": null,
  "editUrl": null,
  "myRole": "Edit",
  "etag": "\"rv-17\""
}
```

```json
// AccessDiff (response to move?dryRun=true)
{
  "gains": [{ "principal": "group:customer-service", "space": "retoure-technik", "from": "None", "to": "Edit" }],
  "losses": [],
  "affectedSpaces": ["retoure-technik", "retoure-api", "retourenportal"]
}
```

## Roles

| # | Method | Path | Role | Request → response | Step |
|---|---|---|---|---|---|
| 13 | GET | `/api/v1/spaces/{id}/roles` | Manage | `[{ principalType, principalId, principalName, role, source }]` for this space only | S4 |
| 14 | PUT | `/api/v1/spaces/{id}/roles/{principalType}/{principalId}` | Manage | `{ role }`. Idempotent, sets the admin assignment. | S4 |
| 15 | DELETE | `/api/v1/spaces/{id}/roles/{principalType}/{principalId}` | Manage | removes only the admin assignment, repo assignments stay | S4 |
| 16 | GET | `/api/v1/spaces/{id}/access` | Manage | effective permissions: who sees what and **why** (`inheritedFrom`, `viaGroup`, `viaVisibility`) | S4 |

`principalType` is `user`, `group` or `everyone` (then `principalId = -`).

## People and groups

| # | Method | Path | Role | Request → response | Step |
|---|---|---|---|---|---|
| 17 | GET | `/api/v1/users?q=` | system admin, otherwise only name and id | list | S2 |
| 18 | GET | `/api/v1/users/{id}` | system admin | `UserDto` with groups and source | S2 |
| 19 | PATCH | `/api/v1/users/{id}` | system admin | `{ isActive?, isSystemAdmin? }` | S2 |
| 20 | GET | `/api/v1/users/{id}/access` | system admin or self | all visible spaces with role and reason | S4 |
| 21 | GET | `/api/v1/groups?q=` | signed in | list `{ id, name, source, memberCount }` | S2 |
| 22 | POST | `/api/v1/groups` | system admin | `{ name }`, source `Api` | S7 |
| 23 | GET | `/api/v1/groups/{id}` | system admin | with members | S7 |
| 24 | PATCH | `/api/v1/groups/{id}` | system admin | `{ name }` only for source `Api` | S7 |
| 25 | DELETE | `/api/v1/groups/{id}` | system admin | only source `Api`; assignments are deleted with it | S7 |
| 26 | PUT | `/api/v1/groups/{id}/members/{userId}` | system admin | member with source `Api` | S7 |
| 27 | DELETE | `/api/v1/groups/{id}/members/{userId}` | system admin | only source `Api` | S7 |

## Tokens

| # | Method | Path | Role | Request → response | Step |
|---|---|---|---|---|---|
| 28 | GET | `/api/v1/spaces/{id}/publish-tokens` | Manage | `[{ id, name, prefix, createdAt, lastUsedAt, expiresAt }]` | S5 |
| 29 | POST | `/api/v1/spaces/{id}/publish-tokens` | Manage | `{ name, expiresAt? }` → `{ token: "sdp_…" }` **visible only once** | S5 |
| 30 | DELETE | `/api/v1/spaces/{id}/publish-tokens/{tokenId}` | Manage | revokes | S5 |
| 31 | GET | `/api/v1/api-tokens` | signed in: own; system admin: all | list | S7 |
| 32 | POST | `/api/v1/api-tokens` | signed in; `kind: scim` system admin only | `{ name, kind: personal/scim, expiresAt }` → `{ token }` | S7 |
| 33 | DELETE | `/api/v1/api-tokens/{tokenId}` | owner or system admin | revokes | S7 |

A personal API token (`sda_`) acts **with the person's permissions**. If the person is deactivated, the token has no effect.

## System

| # | Method | Path | Role | Request → response | Step |
|---|---|---|---|---|---|
| 34 | GET | `/api/v1/audit?from=&to=&actor=&target=&action=` | system admin | pages of `AuditEntry` | S7 |
| 35 | GET | `/api/v1/license` | system admin | `{ customer, edition, maxEditors, activeEditors, validUntil, features[], state }` | S8 |
| 36 | PUT | `/api/v1/license` | system admin | license file (JSON) → checked and stored, otherwise 400 | S8 |
| 37 | GET | `/api/v1/system/info` | system admin | version, uptime, database size, number of spaces/pages/blobs, open outbox entries, recent index errors | S7 |
| 38 | POST | `/api/v1/system/reindex?space=` | system admin | 202, rebuilds index and search (one space or all) | S6 |

## Platform connection (M9)

| # | Method | Path | Role | Request → response | Step |
|---|---|---|---|---|---|
| 39 | GET | `/api/v1/spaces/{id}/platform` | Manage | `{ kind, baseUrl, projectId, tokenSet: true }`, never the token | S11 |
| 40 | PUT | `/api/v1/spaces/{id}/platform` | Manage | `{ kind, baseUrl, projectId, token }`, the server tests the connection before saving | S11 |
| 41 | DELETE | `/api/v1/spaces/{id}/platform` | Manage | – | S11 |

## Audit

Every change to **permissions, spaces, tokens, groups, license and platform connections** is logged. Content changes are in Git, not in the audit.

| Action | Example `before` → `after` |
|---|---|
| `space.created`, `space.updated`, `space.moved`, `space.archived`, `space.deleted` | `{ parent: "retoure" }` → `{ parent: "retoure-service" }` |
| `role.assigned`, `role.removed`, `role.repoProposalApplied` | `{ role: "Read" }` → `{ role: "Edit" }` |
| `token.created`, `token.revoked` | without the token value |
| `group.created`, `group.memberAdded`, `group.memberRemoved` (source API and SCIM) | |
| `user.adminGranted`, `user.deactivated` | |
| `license.installed`, `platform.connected` | |

Retention: 2 years, after that a daily job deletes them (`Audit:RetentionDays`).

## SCIM 2.0

For identity providers (Entra ID, Okta, Keycloak with an extension). Only with a SCIM token (`sds_`) and the license feature `scim`.

| # | Method | Path | Effect |
|---|---|---|---|
| 1 | GET | `/scim/v2/Users?filter=userName eq "…"` | find a person (filters: `userName eq`, `externalId eq`) |
| 2 | POST | `/scim/v2/Users` | create a person. They can sign in afterwards, matched via `externalId` or email on first login |
| 3 | GET | `/scim/v2/Users/{id}` | read a person |
| 4 | PUT | `/scim/v2/Users/{id}` | replace |
| 5 | PATCH | `/scim/v2/Users/{id}` | mainly `active: false` → **offboarding**: sessions and API tokens stop working |
| 6 | DELETE | `/scim/v2/Users/{id}` | deactivate (not delete, versions keep the author) |
| 7 | GET | `/scim/v2/Groups?filter=displayName eq "…"` | find a group |
| 8 | POST | `/scim/v2/Groups` | create a group, source `Scim` |
| 9 | GET | `/scim/v2/Groups/{id}` | read a group |
| 10 | PATCH | `/scim/v2/Groups/{id}` | add/remove members, rename |
| 11 | DELETE | `/scim/v2/Groups/{id}` | delete a group, including its assignments |
| 12 | GET | `/scim/v2/ServiceProviderConfig` | what the server supports (PATCH yes, bulk no, filter yes) |

`/Schemas` and `/ResourceTypes` return fixed JSON files and don't count as logic of their own. Responses in SCIM format (`application/scim+json`), errors as SCIM errors, not as ProblemDetails.
