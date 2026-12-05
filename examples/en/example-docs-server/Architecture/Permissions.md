# Permissions

Implementation of the rules from the concept: **permissions are attached to spaces**, spaces are nested, new spaces are "internal". Everything goes through **one** class: `AccessResolver`.

## Roles

| Role | Code | May | Applies in |
|---|---|---|---|
| Read | `Role.Read` | see pages, search, backlinks, versions | all spaces |
| Comment | `Role.Comment` | like read; comments only with SuperDoc Cloud | (prepared) |
| Edit | `Role.Edit` | write files in server spaces, create drafts for repo spaces | server and draft spaces |
| Manage | `Role.Manage` | assign roles, create subspaces, tokens, move, archive | all spaces |
| System admin | `Users.IsSystemAdmin` | everything, license, audit, global API tokens | server |

Roles are **ordered** (`Read < Comment < Edit < Manage`). The effective role is the maximum of all sources. There are no prohibitions ("deny"). Restricting is only possible via `InheritRoles = false` or `Visibility = Restricted` on a subspace.

## How the effective role comes about

![Algorithm](Permissions/algorithm.viz)

As code, this is a small, pure function over an immutable snapshot:

```csharp
internal sealed class AccessSnapshot   // loaded once, immutable, Version = AccessVersion
{
    public Role RoleOf(User user, SpaceId spaceId)
    {
        if (user.IsSystemAdmin) return Role.Manage;
        var space = Spaces[spaceId];
        if (space.BaseSpaceId is { } baseId) space = Spaces[baseId];       // preview/draft

        var role = Role.None;
        for (var s = space; s is not null; s = s.InheritRoles ? Parent(s) : null)
            role = Max(role, AssignedRole(s.Id, user.Id, user.GroupIds));  // person, groups, Everyone

        if (EffectiveVisibility(space) == Visibility.Internal) role = Max(role, Role.Read);
        if (space.ArchivedAt is not null && role < Role.Manage) return Role.None;
        return role;
    }
}
```

- **Snapshot** = all spaces (Id, Parent, Visibility, InheritRoles, Archived) and all assignments. With 2,000 spaces and 20,000 assignments that is a few MB.
- Every change to spaces, roles or groups increments `AccessVersion` in the same transaction. The resolver reloads the snapshot when the version has changed.
- **Groups of the person** come from `GroupMembers` and are loaded once per request (`ICurrentUser.GroupIds`), cache 60 s.
- `GetVisibleSpacesAsync` computes `RoleOf` for all spaces and caches the result per `(UserId, AccessVersion)`. That is the filter for search, navigation, SSE and backlinks.

## Example

From the concept: domain "Retoure" (returns) with areas for service and engineering.

| Space | Kind | Visibility | InheritRoles | Assignments |
|---|---|---|---|---|
| `retoure` | Server | Internal | – | `retoure-po`: manage |
| └ `retoure-service` | Server | Inherit | yes | `customer-service`: edit |
| └ `retoure-technik` | Server | **Restricted** | yes | `team-loans`: edit |
| &nbsp;&nbsp;└ `retoure-api` | Repo | Inherit | yes | from `superdoc.yml`: `team-loans`: read |
| &nbsp;&nbsp;└ `retourenportal` | Repo | Inherit | yes | – |

Result:

| Person (groups) | retoure | retoure-service | retoure-technik | retoure-api |
|---|---|---|---|---|
| Ana (`retoure-po`) | manage | manage | manage | manage |
| Ben (`customer-service`) | read | **edit** | **invisible (404)** | **invisible (404)** |
| Cem (`team-loans`) | read | read | edit | edit |
| Dora (no group) | read | read | invisible | invisible |

*Cem inherits "edit" in `retoure-api` from the parent space. In the repo space this means: create drafts with an MR (M9), not write directly.*

## Enforcing at every endpoint

Every endpoint with `{space}` gets a filter. It resolves the slug, checks the role and puts the space into `HttpContext.Items`. Without read permission the answer is **404**; if only the higher permission is missing, **403**.

```csharp
var files = app.MapGroup("/api/spaces/{space}").RequireAuthorization();

files.MapGet("/file", ReadFile).RequireSpaceRole(Role.Read);
files.MapPut("/file", WriteFile).RequireSpaceRole(Role.Edit).RequireSpaceKind(SpaceKind.Server, SpaceKind.Draft);
```

An **architecture test** counts all endpoints with `{space}` or `{id}` and fails if one has neither `RequireSpaceRole` nor `RequireSystemAdmin` nor `AllowAnonymous`.

## Who may do what in the API?

| Action | required role |
|---|---|
| read a space, search, backlinks, versions | read |
| write, rename, delete a file (server space) | edit |
| create a draft for a repo space and submit it as an MR | edit |
| create a subspace | manage on the parent space |
| move a space | manage on the space **and** on the new parent space |
| assign roles | manage; at most `Manage` can be assigned |
| create, revoke a publish token | manage |
| archive, restore a space | manage |
| delete a space permanently (archived ones only) | system admin |
| create groups, members (source API) | system admin |
| license, audit, global API tokens, reindex | system admin |

## Publish tokens and `superdoc.yml`

- A publish token belongs to **exactly one** repo space and may only call `POST /api/v1/publish` and `DELETE /api/v1/previews/{ref}`. It is not a person and has no role.
- `access` in `superdoc.yml` becomes assignments with `Source = Repo`. Every publication replaces all repo assignments of this space. Admin assignments remain.
- Limits from `SpacePolicies` are stronger: `NeverInternal` enforces `Restricted`, `AllowedParentSlug` rejects a different `parent`, `AcceptRepoProposals = false` ignores `access`.
- A proposal may assign at most `Edit`, never `Manage`.

## Permission tests (mandatory before every release)

| Test | Expectation |
|---|---|
| Dora calls `GET /api/spaces/retoure-technik/files` | 404, same answer as for a space that does not exist |
| Dora searches for a word that only appears in `retoure-api` | 0 hits |
| Dora opens a page in `retoure` that embeds `retoure-api` | page 200, embed 404 → placeholder "no access" |
| backlinks of a page in `retoure` that `retoure-technik` links to | link from `retoure-technik` is missing for Dora |
| SSE: change in `retoure-technik` | arrives at Cem, not at Ben |
| live: Ben opens a page in `retoure-technik` | `error` `not-found`, just like the 404 for REST |
| live: Ben has a page open, his read permission is revoked | `closed` with `access`, no further steps |
| `/api/resolve?link=space:retoure-api/X.md` for Ben | 404, no title |
| Ben writes in `retoure` | 403 (he sees the space but may not write) |
| move `retoure-technik` under `retoure-service` with `dryRun` | list: who gains or loses which role |
| token of `retoure-api` publishes with `space: retourenportal` | 403, nothing written |
| `superdoc.yml` proposes `access.edit: [all]`, policy `AcceptRepoProposals = false` | no repo assignments |
