# Getting started

A concrete start for **S1 Scaffold**. After that, continue with the steps from [Implementation](../Implementation.md).

## Create the solution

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

`Directory.Build.props` in the `server/` folder:

```xml
<Project>
  <PropertyGroup>
    <TargetFramework>net11.0</TargetFramework>
    <Nullable>enable</Nullable>
    <ImplicitUsings>enable</ImplicitUsings>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
    <InvariantGlobalization>false</InvariantGlobalization> <!-- German sorting, umlauts -->
  </PropertyGroup>
</Project>
```

## Order in S1

| # | Task | Check the result |
|---|---|---|
| 1 | Folders `Common/` and `Modules/<Name>/`, each with `Add…`/`Map…` as empty methods | builds |
| 2 | `SpacePath` as a `readonly record struct` with `Parse` and `TryParse`, unit tests from the table in [Storage](../Architecture/Storage.md#checking-paths) | tests green |
| 3 | Options classes (`SuperDocOptions`, `OidcOptions`, …) with `ValidateDataAnnotations().ValidateOnStart()` | starting without `PublicUrl` aborts with a clear message |
| 4 | `compose.dev.yml` with `postgres:17` and Keycloak for development | `docker compose -f compose.dev.yml up` |
| 5 | `AppDbContext` with Npgsql (`UseSnakeCaseNamingConvention` not needed, names as in the code), first migration with `Users`, `Spaces`, `DataProtectionKeys`, extension `pg_trgm` | `dotnet ef database update` creates the tables |
| 6 | `MigrateAndRunAsync`: migrations at startup under `pg_advisory_lock`, abort if the DB is newer than the server | two servers started at the same time migrate only once |
| 7 | `IExceptionHandler` → ProblemDetails with `type`, `traceId` | an unknown error results in a 500 as JSON without a stack trace |
| 8 | Health checks `live`/`ready`, Prometheus endpoint | `curl /health/ready` |
| 9 | OpenAPI + Scalar under `/docs` | page shows the endpoints |
| 10 | UI: `vite build` into `wwwroot`, `MapFallbackToFile` | `/` shows the app |
| 11 | Dockerfile (chiseled), bundled `docker-compose.yml` | container starts as non-root with `read_only: true` |
| 12 | Test factory with Testcontainers: one PostgreSQL per test run, migrated template, database per test class | first API test green |
| 13 | CI: `dotnet build`, `dotnet test` (against PostgreSQL 16, 17, 18), build the image, `dotnet list package --vulnerable` | pipeline green |

## One feature from start to finish, as a pattern

This is what an endpoint looks like following the rules from [Modules](../Architecture/Modules.md), here "read file" from S3:

```csharp
// Modules/Content/Endpoints/ReadFile.cs
internal static class ReadFile
{
    public static RouteHandlerBuilder Map(RouteGroupBuilder group) =>
        group.MapGet("/file", Handle)
             .RequireSpaceRole(Role.Read)
             .WithName("ReadFile")
             .WithSummary("Text content of a file, optionally in an earlier version")
             .Produces<string>(200, "text/plain")
             .ProducesProblem(404);

    private static async Task<IResult> Handle(
        [FromQuery] string path, [FromQuery] string? rev,
        SpaceContext space,                       // set by the filter: Id, Kind, Role
        IContentStore store, HttpContext http, CancellationToken ct)
    {
        var p = SpacePath.Parse(path);            // throws → 400 invalid-path
        var file = rev is null
            ? await store.ReadAsync(space.Id, p, ct)
            : await store.ReadRevisionAsync(space.Id, p, RevisionId.Parse(rev), ct);

        http.Response.Headers.ETag = file.ETag.ToString();
        return TypedResults.Text(file.Text, "text/plain; charset=utf-8");
    }
}
```

<card title="What is deliberately missing" tone="info">
No repository layer over EF Core, no mediator library, no AutoMapper profiles. Handlers use `AppDbContext` directly and map DTOs by hand. With around 80 endpoints that is less code and easier to read.
</card>
