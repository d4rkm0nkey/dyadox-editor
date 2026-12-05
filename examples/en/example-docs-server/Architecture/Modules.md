# Modules

The server is a **modular monolith**: one project, one process, but clearly separated modules. Each module is a folder under `Modules/` with its own tables, its own endpoints and a small public interface. Everything else is `internal`.

![Modules](Modules/modules.viz)

*Solid = direct call through an interface · dashed = event via the outbox table.*

## Rules

1. **Dependencies point downwards**: entry → core → derived. The core knows neither search nor SSE. It reports changes as events.
2. **Each module owns its tables.** A module never reads other modules' tables directly but asks the module through its interface. A shared `AppDbContext` is still allowed; an architecture test checks the rule.
3. **Each module has exactly two entry points**: `Add<Module>(IServiceCollection, IConfiguration)` and `Map<Module>(IEndpointRouteBuilder)`. `Program.cs` calls only these.
4. **Events instead of callbacks, via the outbox.** `Content` writes `ContentChanged` to `OutboxEvents` in the same transaction as the content. The outbox worker distributes it to Indexing, Events and Licensing. That keeps the write path fast, and no event is lost in a crash.
5. **Permissions only via `IAccessResolver`.** No module compares roles itself.

## Profiles

| Module | Task | Tables | Public interface | Endpoints | Step |
|---|---|---|---|---|---|
| **Identity** | OIDC sign-in, create and reconcile users and groups, API tokens, SCIM 2.0 | `Users`, `Groups`, `GroupMembers`, `ApiTokens`, `UserSettings` | `ICurrentUser`, `IGroupDirectory` | `/auth/*`, `/api/me*`, `/api/v1/users*`, `/api/v1/groups*`, `/api/v1/api-tokens*`, `/scim/v2/*` | S2, S10 |
| **Spaces** | space tree, create, nest, move, archive, preview and draft spaces | `Spaces`, `SpacePolicies` | `ISpaceDirectory` | `/api/nav`, `/api/v1/spaces*` | S3 |
| **Access** | assign roles, compute the effective role, return visible spaces, check moves in advance | `RoleAssignments`, `AccessVersion` | `IAccessResolver` | `/api/v1/spaces/{id}/roles*`, `/api/v1/spaces/{id}/access`, `/api/v1/users/{id}/access` | S4 |
| **Content** | read and write files, live editing (WebSocket, steps, checkpoints), editing sessions, versions, export, outbox | `Blobs`, `Files`, `DocSteps`, `FileRevisions`, `ChangeSets`, `OutboxEvents` | `IContentStore`, `IOutbox` | `/api/spaces/{space}/*` (files), `/api/live` | S3, S9, S10 |
| **Publishing** | accept and check packages, evaluate `superdoc.yml`, publish tokens, previews | `Publications`, `PublishTokens` | – | `/api/v1/publish*`, `/api/v1/spaces/{id}/publish-tokens*`, `/ci/*` | S5, S10 |
| **Indexing** | extract titles, headings, text and links from `.md`/`.viz`, backlinks, broken links | `Pages` (with `Search` column), `Links` | `ILinkIndex` | `/api/spaces/{space}/backlinks`, `/api/resolve`, `/api/v1/system/reindex` | S6 |
| **Search** | full-text search with permission filter, hits with snippet, suggestions while typing | – (reads `Pages`) | `ISearchIndex` | `/api/search` | S6 |
| **Events** | SSE connections, filter events per person by permissions, `LISTEN` on PostgreSQL | – | – | `/api/events` | S3 |
| **Audit** | log changes to permissions, spaces and tokens | `AuditEntries` | `IAuditLog` | `/api/v1/audit` | S7 |
| **Licensing** | check license, count editors, unlock features | `License`, `EditorActivity` | `ILicense` | `/api/v1/license` | S8 |
| **Platform** | connection to GitLab/GitHub per space, create branch + commit + MR, query status | `PlatformConnections`, `Drafts` | `IGitPlatform` (per provider) | `/api/spaces/{space}/drafts*`, `/api/v1/spaces/{id}/platform` | S11 |

## Project structure

```text
SuperDoc.Server.slnx
├─ src/SuperDoc.Server/
│  ├─ Program.cs                     only Add…/Map… of the modules, middleware order
│  ├─ appsettings.json
│  ├─ Common/
│  │  ├─ SpacePath.cs                check and normalize paths (like normalizePath in the POC)
│  │  ├─ Problems.cs                 error codes → ProblemDetails
│  │  ├─ RequireSpaceRole.cs         endpoint filter for permissions
│  │  ├─ Outbox/                     OutboxWriter (in the transaction), OutboxWorker (LISTEN/NOTIFY)
│  │  └─ Data/AppDbContext.cs        one DbContext (Npgsql), configuration per module
│  ├─ Modules/
│  │  ├─ Identity/                   IdentityModule.cs, CurrentUser.cs, GroupSync.cs, Tokens/, Scim/
│  │  ├─ Spaces/                     SpacesModule.cs, Space.cs, SpaceDirectory.cs, Endpoints/
│  │  ├─ Access/                     AccessModule.cs, Role.cs, AccessResolver.cs, AccessSnapshot.cs
│  │  ├─ Content/                    ContentModule.cs, DbContentStore.cs, EditSessions.cs, FastImportExporter.cs, BlobCleanupJob.cs
│  │  │  └─ Live/                    LiveEndpoint.cs, LiveHub.cs, LiveDocCache.cs, TextChanges.cs, CheckpointWorker.cs, Messages.cs
│  │  ├─ Publishing/                 PublishingModule.cs, PackageReader.cs, SuperdocYml.cs, PreviewCleanupJob.cs
│  │  ├─ Indexing/                   IndexingModule.cs, MarkdownExtractor.cs, LinkResolver.cs, IndexWorker.cs
│  │  ├─ Search/                     SearchModule.cs, PostgresSearch.cs
│  │  ├─ Events/                     EventsModule.cs, SseHub.cs
│  │  ├─ Audit/                      AuditModule.cs, AuditLog.cs
│  │  ├─ Licensing/                  LicensingModule.cs, LicenseVerifier.cs, EditorCounter.cs
│  │  └─ Platform/                   PlatformModule.cs, GitLabPlatform.cs, GitHubPlatform.cs, DraftService.cs
│  ├─ Migrations/
│  └─ wwwroot/                       built UI (vite build), copied in the Docker build
├─ tests/SuperDoc.Server.Tests/
│  ├─ Unit/                          SpacePath, AccessResolver, MarkdownExtractor, LicenseVerifier, TextChanges (test cases from @codemirror/state)
│  ├─ Api/                           endpoints via WebApplicationFactory, PostgreSQL via Testcontainers
│  ├─ Live/                          convergence: simulated browsers against the real server
│  ├─ Security/                      permission matrix, endpoint coverage, path escapes, WebSocket origin
│  └─ Architecture/                  module boundaries
└─ Dockerfile
```

## Interfaces in code

The signatures are a proposal. They define what a module offers, not how it does it.

```csharp
// Access ──────────────────────────────────────────────────────────────
public enum Role { None = 0, Read = 1, Comment = 2, Edit = 3, Manage = 4 }

public interface IAccessResolver
{
    ValueTask<Role> GetRoleAsync(UserId user, SpaceId space, CancellationToken ct);
    /// All spaces the person may at least read. For search, navigation, SSE, backlinks.
    ValueTask<IReadOnlySet<SpaceId>> GetVisibleSpacesAsync(UserId user, CancellationToken ct);
    /// What changes if space hangs under newParent? For "move" with preview.
    Task<AccessDiff> PreviewMoveAsync(SpaceId space, SpaceId? newParent, CancellationToken ct);
}

// Content ─────────────────────────────────────────────────────────────
public sealed record FileEntry(string Path, EntryType Type);          // like Entry in the POC
public sealed record FileContent(string Text, ETag ETag, int Version);  // ETag = SHA-256 of the current text, Version = HeadVersion
public sealed record PackageFile(SpacePath Path, byte[] Content, BlobHash Hash);

public interface IContentStore
{
    Task<IReadOnlyList<FileEntry>> ListAsync(SpaceId space, CancellationToken ct);
    Task<FileContent> ReadAsync(SpaceId space, SpacePath path, CancellationToken ct);
    Task<Stream> OpenRawAsync(SpaceId space, SpacePath path, CancellationToken ct);
    /// For PUT: text files become a live step internally, raw files are replaced directly.
    Task<ETag> WriteAsync(SpaceId space, SpacePath path, string text, ETag? ifMatch, UserId by, CancellationToken ct);
    Task RemoveAsync(SpaceId space, SpacePath path, UserId by, CancellationToken ct);
    Task RenameAsync(SpaceId space, SpacePath from, SpacePath to, UserId by, CancellationToken ct);
    Task MkdirAsync(SpaceId space, SpacePath path, CancellationToken ct);
    /// Replaces the whole state (publishing). One transaction: old or new state, never mixed.
    /// null = no change (Unchanged).
    Task<ChangeSetId?> ReplaceAllAsync(SpaceId space, IReadOnlyList<PackageFile> files, ChangeSetInfo info, CancellationToken ct);
    Task<Page<RevisionInfo>> FileHistoryAsync(SpaceId space, SpacePath path, Cursor? cursor, CancellationToken ct);
    Task<Page<ChangeSetInfo>> SpaceHistoryAsync(SpaceId space, Cursor? cursor, CancellationToken ct);
    Task<FileContent> ReadRevisionAsync(SpaceId space, SpacePath path, RevisionId rev, CancellationToken ct);
    /// Comparison of two spaces via the hashes in Files (preview, draft).
    Task<IReadOnlyList<PathDiff>> CompareAsync(SpaceId a, SpaceId b, CancellationToken ct);
    /// git fast-import stream: one commit per change set.
    Task ExportAsync(SpaceId space, Stream output, CancellationToken ct);
    /// Write open live steps as a checkpoint immediately. Before export, submitting a draft, comparison.
    Task FlushAsync(SpaceId space, CancellationToken ct);
}

// Search ──────────────────────────────────────────────────────────────
public sealed record SearchHit(SpaceId Space, string Path, string Title, string Snippet, double Rank);

public interface ISearchIndex
{
    Task<IReadOnlyList<SearchHit>> QueryAsync(string query, IReadOnlySet<SpaceId> within, int take, CancellationToken ct);
    Task<IReadOnlyList<SearchHit>> SuggestTitlesAsync(string prefix, IReadOnlySet<SpaceId> within, int take, CancellationToken ct);
}
// The Indexing module writes the index directly into Pages; PostgreSQL generates the search column.

// Platform (M9) ───────────────────────────────────────────────────────
public interface IGitPlatform
{
    string Kind { get; }                                   // "gitlab" | "github"
    Task<ChangeRequest> SubmitAsync(PlatformConnection c, SubmitRequest r, CancellationToken ct);
    Task<ChangeRequestState> GetStateAsync(PlatformConnection c, string changeRequestId, CancellationToken ct);
}

// Common ──────────────────────────────────────────────────────────────
public sealed record ContentChanged(SpaceId Space, IReadOnlyList<PathChange> Changes, IReadOnlyList<UserId> By, ChangeSetId ChangeSet);
public interface IOutbox { void Add<T>(T evt) where T : notnull; }   // attaches to the running DbContext transaction
public interface IOutboxHandler<T> { Task HandleAsync(T evt, CancellationToken ct); }
```

## Program.cs in brief

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services
    .AddCommon(builder.Configuration)          // DbContext (Npgsql), Problems, Outbox, HybridCache, OpenTelemetry, Data Protection
    .AddIdentityModule(builder.Configuration)  // OIDC, cookie, JWT, tokens, SCIM
    .AddSpacesModule().AddAccessModule().AddContentModule(builder.Configuration)
    .AddPublishingModule(builder.Configuration).AddIndexingModule().AddSearchModule()
    .AddEventsModule().AddAuditModule().AddLicensingModule(builder.Configuration).AddPlatformModule();

var app = builder.Build();

app.UseExceptionHandler();      // ProblemDetails for everything
app.UseForwardedHeaders();      // behind a reverse proxy
app.UseSecurityHeaders();       // CSP, nosniff, Referrer-Policy
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
var publicUrl = app.Services.GetRequiredService<IOptions<SuperDocOptions>>().Value.PublicUrl;
app.UseWebSockets(new() { KeepAliveInterval = TimeSpan.FromSeconds(25), AllowedOrigins = { publicUrl } }); // for /api/live
app.UseAntiforgeryHeaderCheck(); // cookie requests that write need X-SuperDoc: 1

app.MapIdentity().MapSpaces().MapAccess().MapContent().MapPublishing()
   .MapIndexing().MapSearch().MapEvents().MapAudit().MapLicensing().MapPlatform();
app.MapOperations();            // /health/*, /metrics, /openapi, /docs
app.MapFallbackToFile("index.html");

await app.MigrateAndRunAsync(); // migrations at startup under pg_advisory_lock, then Run
```
