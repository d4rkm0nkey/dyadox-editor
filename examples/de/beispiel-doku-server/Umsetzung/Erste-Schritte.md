# Erste Schritte

Konkreter Start für **S1 Gerüst**. Danach geht es mit den Schritten aus [Umsetzung](../Umsetzung.md) weiter.

## Lösung anlegen

```bash
mkdir server && cd server
dotnet new sln -n SuperDoc.Server --format slnx
dotnet new web    -n SuperDoc.Server       -o src/SuperDoc.Server
dotnet new xunit3 -n SuperDoc.Server.Tests -o tests/SuperDoc.Server.Tests
dotnet sln add src/SuperDoc.Server tests/SuperDoc.Server.Tests
dotnet add tests/SuperDoc.Server.Tests reference src/SuperDoc.Server

cd src/SuperDoc.Server
dotnet add package Npgsql.EntityFrameworkCore.PostgreSQL
dotnet add package Microsoft.EntityFrameworkCore.Design
dotnet add package Microsoft.AspNetCore.OpenApi
dotnet add package Scalar.AspNetCore
dotnet add package Microsoft.AspNetCore.Authentication.OpenIdConnect
dotnet add package Microsoft.AspNetCore.Authentication.JwtBearer
dotnet add package Microsoft.Extensions.Caching.Hybrid
dotnet add package Microsoft.AspNetCore.DataProtection.EntityFrameworkCore
dotnet add package Markdig
dotnet add package YamlDotNet
dotnet add package OpenTelemetry.Extensions.Hosting
dotnet add package OpenTelemetry.Instrumentation.AspNetCore
dotnet add package OpenTelemetry.Exporter.Prometheus.AspNetCore

cd ../../tests/SuperDoc.Server.Tests
dotnet add package Microsoft.AspNetCore.Mvc.Testing
dotnet add package Testcontainers.PostgreSql
```

`Directory.Build.props` im Ordner `server/`:

```xml
<Project>
  <PropertyGroup>
    <TargetFramework>net11.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
    <InvariantGlobalization>false</InvariantGlobalization> <!-- deutsche Sortierung, Umlaute -->
  </PropertyGroup>
</Project>
```

## Reihenfolge in S1

| # | Aufgabe | Ergebnis prüfen |
|---|---|---|
| 1 | Ordner `Common/` und `Modules/<Name>/` mit je `Add…`/`Map…` als leere Methoden | baut |
| 2 | `SpacePath` als `readonly record struct` mit `Parse` und `TryParse`, Unit-Tests aus der Tabelle in [Speicher](../Architektur/Speicher.md#pfade-prüfen) | Tests grün |
| 3 | Optionen-Klassen (`SuperDocOptions`, `OidcOptions`, …) mit `ValidateDataAnnotations().ValidateOnStart()` | Start ohne `PublicUrl` bricht mit klarer Meldung ab |
| 4 | `compose.dev.yml` mit `postgres:17` und Keycloak für die Entwicklung | `docker compose -f compose.dev.yml up` |
| 5 | `AppDbContext` mit Npgsql (`UseSnakeCaseNamingConvention` nicht nötig, Namen wie im Code), erste Migration mit `Users`, `Spaces`, `DataProtectionKeys`, Erweiterung `pg_trgm` | `dotnet ef database update` legt die Tabellen an |
| 6 | `MigrateAndRunAsync`: Migrationen beim Start unter `pg_advisory_lock`, Abbruch wenn die DB neuer ist als der Server | zwei gleichzeitig gestartete Server migrieren nur einmal |
| 7 | `IExceptionHandler` → ProblemDetails mit `type`, `traceId` | unbekannter Fehler ergibt 500 als JSON ohne Stacktrace |
| 8 | Health Checks `live`/`ready`, Prometheus-Endpunkt | `curl /health/ready` |
| 9 | OpenAPI + Scalar unter `/docs` | Seite zeigt die Endpunkte |
| 10 | Oberfläche: `vite build` nach `wwwroot`, `MapFallbackToFile` | `/` zeigt die App |
| 11 | Dockerfile (chiseled), mitgelieferte `docker-compose.yml` | Container startet als Nicht-Root mit `read_only: true` |
| 12 | Test-Fabrik mit Testcontainers: ein PostgreSQL je Testlauf, migrierte Vorlage, Datenbank je Testklasse | erster API-Test grün |
| 13 | CI: `dotnet build`, `dotnet test` (gegen PostgreSQL 16, 17, 18), Image bauen, `dotnet list package --vulnerable` | Pipeline grün |

## Eine Funktion von Anfang bis Ende, als Muster

So sieht ein Endpunkt nach den Regeln aus [Module](../Architektur/Module.md) aus, hier „Datei lesen“ aus S3:

```csharp
// Modules/Content/Endpoints/ReadFile.cs
internal static class ReadFile
{
    public static RouteHandlerBuilder Map(RouteGroupBuilder group) =>
        group.MapGet("/file", Handle)
             .RequireSpaceRole(Role.Read)
             .WithName("ReadFile")
             .WithSummary("Textinhalt einer Datei, optional in einer früheren Version")
             .Produces<string>(200, "text/plain")
             .ProducesProblem(404);

    private static async Task<IResult> Handle(
        [FromQuery] string path, [FromQuery] string? rev,
        SpaceContext space,                       // vom Filter gesetzt: Id, Kind, Rolle
        IContentStore store, HttpContext http, CancellationToken ct)
    {
        var p = SpacePath.Parse(path);            // wirft → 400 invalid-path
        var file = rev is null
            ? await store.ReadAsync(space.Id, p, ct)
            : await store.ReadRevisionAsync(space.Id, p, RevisionId.Parse(rev), ct);

        http.Response.Headers.ETag = file.ETag.ToString();
        return TypedResults.Text(file.Text, "text/plain; charset=utf-8");
    }
}
```

<card title="Was bewusst fehlt" tone="info">
Keine Repository-Schicht über EF Core, keine Mediator-Bibliothek, keine AutoMapper-Profile. Handler nutzen `AppDbContext` direkt und bilden DTOs von Hand ab. Das ist bei rund 80 Endpunkten weniger Code und leichter zu lesen.
</card>
