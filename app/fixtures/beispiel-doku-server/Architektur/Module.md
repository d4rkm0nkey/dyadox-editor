# Module

Der Server ist ein **modularer Monolith**: ein Projekt, ein Prozess, aber klar getrennte Module. Jedes Modul ist ein Ordner unter `Modules/` mit eigenen Tabellen, eigenen Endpunkten und einer kleinen öffentlichen Schnittstelle. Alles andere ist `internal`.

![Module](Module/module.viz)

*Durchgezogen = direkter Aufruf über eine Schnittstelle · gestrichelt = Ereignis über die Outbox-Tabelle.*

## Regeln

1. **Abhängigkeiten zeigen nach unten**: Eingang → Kern → Ableitungen. Der Kern kennt weder Suche noch SSE. Er meldet Änderungen als Ereignis.
2. **Jedes Modul besitzt seine Tabellen.** Ein Modul liest fremde Tabellen nie direkt, sondern fragt das Modul über dessen Schnittstelle. Eine gemeinsame `AppDbContext` ist trotzdem erlaubt, die Regel prüft ein Architekturtest.
3. **Jedes Modul hat genau zwei Einstiege**: `Add<Modul>(IServiceCollection, IConfiguration)` und `Map<Modul>(IEndpointRouteBuilder)`. `Program.cs` ruft nur diese auf.
4. **Ereignisse statt Rückrufe, über die Outbox.** `Content` schreibt `ContentChanged` in derselben Transaktion wie den Inhalt in `OutboxEvents`. Der Outbox-Worker verteilt es an Indexing, Events und Licensing. So bleibt der Schreibweg schnell, und kein Ereignis geht bei einem Absturz verloren.
5. **Rechte nur über `IAccessResolver`.** Kein Modul vergleicht selbst Rollen.

## Steckbriefe

| Modul | Aufgabe | Tabellen | Öffentliche Schnittstelle | Endpunkte | Schritt |
|---|---|---|---|---|---|
| **Identity** | OIDC-Anmeldung, Nutzer und Gruppen anlegen und abgleichen, API-Tokens, SCIM 2.0 | `Users`, `Groups`, `GroupMembers`, `ApiTokens`, `UserSettings` | `ICurrentUser`, `IGroupDirectory` | `/auth/*`, `/api/me*`, `/api/v1/users*`, `/api/v1/groups*`, `/api/v1/api-tokens*`, `/scim/v2/*` | S2, S10 |
| **Spaces** | Space-Baum, anlegen, verschachteln, umhängen, archivieren, Vorschau- und Entwurfs-Spaces | `Spaces`, `SpacePolicies` | `ISpaceDirectory` | `/api/nav`, `/api/v1/spaces*` | S3 |
| **Access** | Rollen vergeben, effektive Rolle berechnen, sichtbare Spaces liefern, Umhängen vorab prüfen | `RoleAssignments`, `AccessVersion` | `IAccessResolver` | `/api/v1/spaces/{id}/roles*`, `/api/v1/spaces/{id}/access`, `/api/v1/users/{id}/access` | S4 |
| **Content** | Dateien lesen und schreiben, Live-Bearbeitung (WebSocket, Schritte, Checkpoints), Bearbeitungssitzungen, Versionen, Export, Outbox | `Blobs`, `Files`, `DocSteps`, `FileRevisions`, `ChangeSets`, `OutboxEvents` | `IContentStore`, `IOutbox` | `/api/spaces/{space}/*` (Dateien), `/api/live` | S3, S9, S10 |
| **Publishing** | Pakete annehmen und prüfen, `superdoc.yml` auswerten, Veröffentlichungs-Token, Vorschauen | `Publications`, `PublishTokens` | – | `/api/v1/publish*`, `/api/v1/spaces/{id}/publish-tokens*`, `/ci/*` | S5, S10 |
| **Indexing** | Titel, Überschriften, Text und Links aus `.md`/`.viz` ziehen, Backlinks, kaputte Links | `Pages` (mit `Search`-Spalte), `Links` | `ILinkIndex` | `/api/spaces/{space}/backlinks`, `/api/resolve`, `/api/v1/system/reindex` | S6 |
| **Search** | Volltextsuche mit Rechtefilter, Treffer mit Ausschnitt, Vorschläge beim Tippen | – (liest `Pages`) | `ISearchIndex` | `/api/search` | S6 |
| **Events** | SSE-Verbindungen, Ereignisse je Person nach Rechten filtern, `LISTEN` auf PostgreSQL | – | – | `/api/events` | S3 |
| **Audit** | Rechte-, Space- und Token-Änderungen protokollieren | `AuditEntries` | `IAuditLog` | `/api/v1/audit` | S7 |
| **Licensing** | Lizenz prüfen, Bearbeiter zählen, Funktionen freischalten | `License`, `EditorActivity` | `ILicense` | `/api/v1/license` | S8 |
| **Platform** | Verbindung zu GitLab/GitHub je Space, Branch + Commit + MR anlegen, Status abfragen | `PlatformConnections`, `Drafts` | `IGitPlatform` (je Anbieter) | `/api/spaces/{space}/drafts*`, `/api/v1/spaces/{id}/platform` | S11 |

## Projektstruktur

```text
SuperDoc.Server.slnx
├─ src/SuperDoc.Server/
│  ├─ Program.cs                     nur Add…/Map… der Module, Middleware-Reihenfolge
│  ├─ appsettings.json
│  ├─ Common/
│  │  ├─ SpacePath.cs                Pfad prüfen und normalisieren (wie normalizePath im POC)
│  │  ├─ Problems.cs                 Fehlercodes → ProblemDetails
│  │  ├─ RequireSpaceRole.cs         Endpunkt-Filter für Rechte
│  │  ├─ Outbox/                     OutboxWriter (in der Transaktion), OutboxWorker (LISTEN/NOTIFY)
│  │  └─ Data/AppDbContext.cs        eine DbContext (Npgsql), Konfiguration je Modul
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
│  └─ wwwroot/                       gebaute Oberfläche (vite build), im Docker-Build kopiert
├─ tests/SuperDoc.Server.Tests/
│  ├─ Unit/                          SpacePath, AccessResolver, MarkdownExtractor, LicenseVerifier, TextChanges (Testfälle aus @codemirror/state)
│  ├─ Api/                           Endpunkte über WebApplicationFactory, PostgreSQL per Testcontainers
│  ├─ Live/                          Konvergenz: simulierte Browser gegen den echten Server
│  ├─ Security/                      Rechte-Matrix, Endpunkt-Abdeckung, Pfad-Ausbrüche, WebSocket-Origin
│  └─ Architecture/                  Modulgrenzen
└─ Dockerfile
```

## Schnittstellen im Code

Die Signaturen sind ein Vorschlag. Sie legen fest, was ein Modul anbietet, nicht wie es das tut.

```csharp
// Access ──────────────────────────────────────────────────────────────
public enum Role { None = 0, Read = 1, Comment = 2, Edit = 3, Manage = 4 }

public interface IAccessResolver
{
    ValueTask<Role> GetRoleAsync(UserId user, SpaceId space, CancellationToken ct);
    /// Alle Spaces, die die Person mindestens lesen darf. Für Suche, Navigation, SSE, Backlinks.
    ValueTask<IReadOnlySet<SpaceId>> GetVisibleSpacesAsync(UserId user, CancellationToken ct);
    /// Was ändert sich, wenn space unter newParent hängt? Für „Umhängen“ mit Vorschau.
    Task<AccessDiff> PreviewMoveAsync(SpaceId space, SpaceId? newParent, CancellationToken ct);
}

// Content ─────────────────────────────────────────────────────────────
public sealed record FileEntry(string Path, EntryType Type);          // wie Entry im POC
public sealed record FileContent(string Text, ETag ETag, int Version);  // ETag = SHA-256 des aktuellen Textes, Version = HeadVersion
public sealed record PackageFile(SpacePath Path, byte[] Content, BlobHash Hash);

public interface IContentStore
{
    Task<IReadOnlyList<FileEntry>> ListAsync(SpaceId space, CancellationToken ct);
    Task<FileContent> ReadAsync(SpaceId space, SpacePath path, CancellationToken ct);
    Task<Stream> OpenRawAsync(SpaceId space, SpacePath path, CancellationToken ct);
    /// Für PUT: Textdateien werden intern ein Live-Schritt, Rohdateien direkt ersetzt.
    Task<ETag> WriteAsync(SpaceId space, SpacePath path, string text, ETag? ifMatch, UserId by, CancellationToken ct);
    Task RemoveAsync(SpaceId space, SpacePath path, UserId by, CancellationToken ct);
    Task RenameAsync(SpaceId space, SpacePath from, SpacePath to, UserId by, CancellationToken ct);
    Task MkdirAsync(SpaceId space, SpacePath path, CancellationToken ct);
    /// Ersetzt den ganzen Stand (Veröffentlichen). Eine Transaktion: alter oder neuer Stand, nie gemischt.
    /// null = keine Änderung (Unchanged).
    Task<ChangeSetId?> ReplaceAllAsync(SpaceId space, IReadOnlyList<PackageFile> files, ChangeSetInfo info, CancellationToken ct);
    Task<Page<RevisionInfo>> FileHistoryAsync(SpaceId space, SpacePath path, Cursor? cursor, CancellationToken ct);
    Task<Page<ChangeSetInfo>> SpaceHistoryAsync(SpaceId space, Cursor? cursor, CancellationToken ct);
    Task<FileContent> ReadRevisionAsync(SpaceId space, SpacePath path, RevisionId rev, CancellationToken ct);
    /// Vergleich zweier Spaces über die Hashes in Files (Vorschau, Entwurf).
    Task<IReadOnlyList<PathDiff>> CompareAsync(SpaceId a, SpaceId b, CancellationToken ct);
    /// git fast-import-Strom: ein Commit je Änderungssatz.
    Task ExportAsync(SpaceId space, Stream output, CancellationToken ct);
    /// Offene Live-Schritte sofort als Checkpoint schreiben. Vor Export, Einreichen eines Entwurfs, Vergleich.
    Task FlushAsync(SpaceId space, CancellationToken ct);
}

// Search ──────────────────────────────────────────────────────────────
public sealed record SearchHit(SpaceId Space, string Path, string Title, string Snippet, double Rank);

public interface ISearchIndex
{
    Task<IReadOnlyList<SearchHit>> QueryAsync(string query, IReadOnlySet<SpaceId> within, int take, CancellationToken ct);
    Task<IReadOnlyList<SearchHit>> SuggestTitlesAsync(string prefix, IReadOnlySet<SpaceId> within, int take, CancellationToken ct);
}
// Geschrieben wird der Index vom Indexing-Modul direkt in Pages; die Suchspalte erzeugt PostgreSQL.

// Platform (M9) ───────────────────────────────────────────────────────
public interface IGitPlatform
{
    string Kind { get; }                                   // "gitlab" | "github"
    Task<ChangeRequest> SubmitAsync(PlatformConnection c, SubmitRequest r, CancellationToken ct);
    Task<ChangeRequestState> GetStateAsync(PlatformConnection c, string changeRequestId, CancellationToken ct);
}

// Common ──────────────────────────────────────────────────────────────
public sealed record ContentChanged(SpaceId Space, IReadOnlyList<PathChange> Changes, IReadOnlyList<UserId> By, ChangeSetId ChangeSet);
public interface IOutbox { void Add<T>(T evt) where T : notnull; }   // hängt an die laufende DbContext-Transaktion an
public interface IOutboxHandler<T> { Task HandleAsync(T evt, CancellationToken ct); }
```

## Program.cs in Kurzform

```csharp
var builder = WebApplication.CreateBuilder(args);

builder.Services
    .AddCommon(builder.Configuration)          // DbContext (Npgsql), Problems, Outbox, HybridCache, OpenTelemetry, Data Protection
    .AddIdentityModule(builder.Configuration)  // OIDC, Cookie, JWT, Tokens, SCIM
    .AddSpacesModule().AddAccessModule().AddContentModule(builder.Configuration)
    .AddPublishingModule(builder.Configuration).AddIndexingModule().AddSearchModule()
    .AddEventsModule().AddAuditModule().AddLicensingModule(builder.Configuration).AddPlatformModule();

var app = builder.Build();

app.UseExceptionHandler();      // ProblemDetails für alles
app.UseForwardedHeaders();      // hinter Reverse Proxy
app.UseSecurityHeaders();       // CSP, nosniff, Referrer-Policy
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
var publicUrl = app.Services.GetRequiredService<IOptions<SuperDocOptions>>().Value.PublicUrl;
app.UseWebSockets(new() { KeepAliveInterval = TimeSpan.FromSeconds(25), AllowedOrigins = { publicUrl } }); // für /api/live
app.UseAntiforgeryHeaderCheck(); // Cookie-Anfragen, die schreiben, brauchen X-SuperDoc: 1

app.MapIdentity().MapSpaces().MapAccess().MapContent().MapPublishing()
   .MapIndexing().MapSearch().MapEvents().MapAudit().MapLicensing().MapPlatform();
app.MapOperations();            // /health/*, /metrics, /openapi, /docs
app.MapFallbackToFile("index.html");

await app.MigrateAndRunAsync(); // Migrationen beim Start unter pg_advisory_lock, dann Run
```
