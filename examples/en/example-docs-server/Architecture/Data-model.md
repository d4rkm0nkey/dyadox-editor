# Data model

**PostgreSQL** (version 16 or later) holds everything: metadata, permissions, **content with versions**, index and search. The server container itself is stateless. How content is stored is described in [Storage](Storage.md).

Four parts with different lifetimes:

| Part | Source of truth? | Lost, what then? |
|---|---|---|
| Identity and permissions | yes | from the backup. Groups from sign-in and SCIM come back on their own. |
| Spaces and publications | yes | from the backup |
| Content and versions | yes (server spaces), copy (repo spaces) | from the backup. Republish repo spaces if necessary. |
| Index, search, backlinks | **no**, derived only | `POST /api/v1/system/reindex` rebuilds everything from `Files` |

## Content

![Content](Data-model/content.viz)

The model takes over the idea of Git: **immutable content, addressed by its hash**. But it stores it in tables, so that writes, versions and index happen in **one transaction**.

| Table | equivalent in Git | Content |
|---|---|---|
| `Blobs` | blob | every file content exactly once, even if it occurs in many spaces and versions |
| `Files` | working directory / HEAD | current state: one blob per space and path. The UI reads from here. `HeadVersion` and `CheckpointVersion` belong to live editing. |
| `DocSteps` | – (like unsaved changes in the editor, but shared) | live steps after the last checkpoint, see [Live editing](Live-editing.md) |
| `FileRevisions` | change of a file in a commit | every change of a path, `BlobHash = null` means deleted |
| `ChangeSets` | commit | changes that belong together: a publication or an editing session in the space, with all authors |
| `OutboxEvents` | – | events for index and SSE, written in the same commit (outbox pattern) |

## Identity

![Identity](Data-model/identity.viz)

- A person is identified uniquely by `(Issuer, Subject)` from the OIDC token, **not** by email.
- Groups from sign-in (`Source = Login`) are reconciled at every sign-in. Groups from SCIM and the API are not affected.
- Tokens are never stored in plain text. The UI shows the prefix (`sda_7Hk2…`) so tokens can be recognized.

## Spaces, permissions, publications

![Spaces](Data-model/spaces.viz)

- `Slug` is **unique across the company** and does not change when a space is moved. Links between spaces (`space:retoure-api/Gutschrift.md`) thus stay valid.
- `PrincipalType` is `User`, `Group` or `Everyone`. `Everyone` is rarely needed, because `Visibility = Internal` does the same for read permissions.
- Preview spaces (`Kind = Preview`) and drafts (`Kind = Draft`) point to their space with `BaseSpaceId` and have its permissions. They do not appear in the tree.
- The system column `xmin` serves as a concurrency token (`UseXminAsConcurrencyToken`), so that two admins cannot move a space at the same time.

## Index, audit, license, platform

![Index](Data-model/index.viz)

`DataProtectionKeys` holds the keys for cookies and encrypted platform tokens (`PersistKeysToDbContext`). That way the container needs no volume.

## Indexes and uniqueness

| Table | Index | Purpose |
|---|---|---|
| `Users` | unique `(Issuer, Subject)` | sign-in |
| `Users` | unique `ScimExternalId` (if set) | SCIM |
| `Groups` | unique `Name` | map groups from claims by name |
| `GroupMembers` | key `(GroupId, UserId, Source)`, index `UserId` | groups of a person |
| `Spaces` | unique `Slug`, index `ParentId`, index `BaseSpaceId` | tree, previews |
| `RoleAssignments` | unique `(SpaceId, PrincipalType, PrincipalId, Source)` | one role per source |
| `PublishTokens`, `ApiTokens` | unique `Hash` | find a token in O(1) |
| `Publications` | index `(SpaceId, ReceivedAt desc)`, unique `(SpaceId, SourceCommit, SourceBranch)` | history, detect duplicate uploads |
| `Blobs` | key `Hash` | deduplication |
| `Files` | key `Id`, unique `(SpaceId, Path)`, index `BlobHash`, index `Id WHERE HeadVersion > CheckpointVersion` | reading, comparison, cleaning up blobs, open checkpoints after startup |
| `DocSteps` | key `(FileId, Version)`, index `At` | catching up on steps, cleanup after 24 h |
| `FileRevisions` | index `(SpaceId, Path, At desc)`, index `ChangeSetId`, index `BlobHash` | history of a page, change set |
| `ChangeSets` | index `(SpaceId, OpenedAt desc)`, unique `(SpaceId) WHERE ClosedAt IS NULL AND Kind = 'Edit'` | history, find the open session of the space |
| `OutboxEvents` | index `Id WHERE ProcessedAt IS NULL` | worker fetches open events |
| `Pages` | key `(SpaceId, Path)`, **GIN** on `Search`, **GIN `gin_trgm_ops`** on `Title` | full text, typos and suggestions while typing |
| `Links` | index `(TargetSpaceId, TargetPath)`, index `(SourceSpaceId, SourcePath)` | backlinks, cleanup on delete |
| `AuditEntries` | index `At desc`, index `(TargetType, TargetId)` | audit queries |

## Setting up PostgreSQL

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;        -- in a migration, needs permission to create

-- Search column: generated, weighted, German stemming ("Gutschriften" finds "Gutschrift")
ALTER TABLE "Pages" ADD COLUMN "Search" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('german', coalesce("Title", '')),    'A') ||
    setweight(to_tsvector('german', coalesce("Headings", '')), 'B') ||
    setweight(to_tsvector('german', coalesce("Body", '')),     'D')
) STORED;
CREATE INDEX "IX_Pages_Search" ON "Pages" USING gin ("Search");
CREATE INDEX "IX_Pages_Title_trgm" ON "Pages" USING gin ("Title" gin_trgm_ops);
```

- EF Core with `Npgsql.EntityFrameworkCore.PostgreSQL`. Npgsql can map the generated column and the GIN indexes (`HasGeneratedTsVectorColumn`, `HasMethod("gin")`). Where not, `migrationBuilder.Sql(...)`.
- Times as `timestamptz`, IDs as `uuid` (`Guid.CreateVersion7()`), hashes as `bytea` (32 bytes).
- The search language (`german`) is a setting (`Search:Language`). For English docs use `english` or `simple`. Changing it requires a reindex.
- Connections via Npgsql's built-in pool. Long work (unpacking, parsing) happens **before** the transaction; transactions stay short.
