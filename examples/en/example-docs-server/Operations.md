# Operations

One **stateless** server container, one PostgreSQL database, a reverse proxy in front. Also runs **without internet**: the image can be transferred as a file, the license is checked offline, there is no telemetry.

![Targets](Operations/status-board.viz)

## Distribution

![Distribution](Operations/distribution.viz)

PostgreSQL comes one of two ways:

| Way | For whom |
|---|---|
| **The customer's existing PostgreSQL** (own server, Kubernetes operator, managed service) | companies with a DB team. Preferred, because backup and monitoring are already in place. |
| **Bundled Compose file** with `postgres:17` as a second container | small companies, tests, design partners |

## Reverse proxy

The proxy must pass WebSockets through and must not close quiet connections after 60 seconds. Example for nginx:

```nginx
location /api/live {
    proxy_pass http://superdoc:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 1h;                 # ping comes every 25 s, timeout only as a limit
}
location /api/events {                     # SSE: do not buffer
    proxy_pass http://superdoc:8080;
    proxy_buffering off;
    proxy_read_timeout 1h;
}
```

Traefik and the common Kubernetes ingress controllers pass WebSockets through without extra settings. `/health/ready` does not check this. The installation guide therefore includes a test with two browsers.

## Docker

```dockerfile
# Build the UI
FROM node:24-alpine AS web
WORKDIR /web
COPY app/package*.json ./
RUN npm ci
COPY app/ .
RUN npm run build                       # → dist/

# Build the server
FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /src
COPY server/ .
RUN dotnet publish src/SuperDoc.Server -c Release -o /out
COPY --from=web /web/dist /out/wwwroot

# Runtime: chiseled = no shell and no package manager, non-root user, no volume
FROM mcr.microsoft.com/dotnet/aspnet:11.0-noble-chiseled
WORKDIR /app
COPY --from=build /out .
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "SuperDoc.Server.dll"]
```

*Without native libraries (no LibGit2Sharp, no SQLite) the chiseled image runs without special cases. Npgsql is pure .NET.*

```yaml
# docker-compose.yml, bundled
services:
  superdoc:
    image: registry.superdoc.dev/superdoc-server:1.0
    restart: unless-stopped
    depends_on: { db: { condition: service_healthy } }
    environment:
      SUPERDOC__PublicUrl: https://superdoc.firma.de
      ConnectionStrings__SuperDoc: Host=db;Database=superdoc;Username=superdoc;Password=${DB_PASSWORD}
      SUPERDOC__Oidc__Authority: https://login.firma.de/realms/firma
      SUPERDOC__Oidc__ClientId: superdoc
      SUPERDOC__Oidc__ClientSecret: ${OIDC_SECRET}
      SUPERDOC__Oidc__AdminGroup: superdoc-admins
    ports: [ "127.0.0.1:8080:8080" ]
  db:
    image: postgres:17
    restart: unless-stopped
    environment:
      POSTGRES_DB: superdoc
      POSTGRES_USER: superdoc
      POSTGRES_PASSWORD: ${DB_PASSWORD}
    volumes: [ "superdoc-db:/var/lib/postgresql/data" ]
    healthcheck: { test: ["CMD", "pg_isready", "-U", "superdoc"], interval: 5s }
volumes:
  superdoc-db:
```

## PostgreSQL requirements

| Item | Requirement |
|---|---|
| Version | 16, 17 or 18 (tested against all three in CI) |
| Extension | `pg_trgm` (included in every standard installation). The migration creates it. If the database user is not allowed to, the DB team creates it once beforehand. |
| Permissions | own user, owner of the database `superdoc`. No superuser. |
| Connection | TLS recommended (`SSL Mode=VerifyFull`), pool in the server (default 50 connections) |
| Text search | configuration `german` (standard in PostgreSQL) |
| PgBouncer | possible in session mode. In transaction mode `LISTEN/NOTIFY` and advisory locks don't work; then a second, direct connection for the outbox worker and live editing (`ConnectionStrings:SuperDocListen`). |

## Configuration

Everything via `appsettings.json` or environment variables (`SUPERDOC__Section__Key`). At startup `ValidateOnStart` checks every setting. If something is missing, the server doesn't start and says what is missing.

| Key | Required | Default | Meaning |
|---|---|---|---|
| `ConnectionStrings:SuperDoc` | yes | – | connection to PostgreSQL |
| `ConnectionStrings:SuperDocListen` | – | as above | direct connection for `LISTEN` (outbox, live) if a PgBouncer in transaction mode sits in front |
| `PublicUrl` | yes | – | address under which people reach the server (redirects, CI templates, links) |
| `Oidc:Authority` | yes | – | issuer of the IdP |
| `Oidc:ClientId`, `Oidc:ClientSecret` | yes | – | OIDC client |
| `Oidc:Scopes` | – | `openid profile email` | more, e.g. `groups` |
| `Oidc:GroupsClaim` | – | `groups` | claim with the groups |
| `Oidc:AdminGroup` | – | – | group of system admins |
| `Oidc:ApiAudience` | – | – | audience for JWTs from scripts; empty = JWT off |
| `Bootstrap:AdminEmail` | – | – | first person with this email becomes system admin |
| `Content:MaxFileBytes` | – | `2097152` | see Storage → Limits |
| `Content:EditSessionIdle` | – | `00:10:00` | pause after which an editing session is completed as a version |
| `Live:CheckpointIdle`, `Live:CheckpointMax` | – | `00:00:03`, `00:00:30` | when steps become a checkpoint |
| `Live:StepRetention` | – | `1.00:00:00` | how long steps stay after the checkpoint for catching up |
| `Live:MaxPeoplePerFile` | – | `50` | people per file |
| `Publishing:MaxPackageBytes` | – | `52428800` | |
| `Publishing:PreviewTtl` | – | `14.00:00:00` | |
| `Search:Language` | – | `german` | PostgreSQL text search configuration |
| `Audit:RetentionDays` | – | `730` | |
| `Telemetry:OtlpEndpoint` | – | – | OpenTelemetry export, empty = off |
| `ForwardedHeaders:KnownProxies` | – | – | IPs of the reverse proxy |

The license lives in the database (table `License`), uploaded via `PUT /api/v1/license`.

## Backup and restore

**Backup = database backup.** The container holds nothing that would need backing up.

| Way | How | When |
|---|---|---|
| DB team's backup | point-in-time recovery (WAL archive, pgBackRest, Barman) or snapshots of the managed service | preferred |
| `pg_dump` | `pg_dump -Fc superdoc > superdoc.dump` nightly, consistent without a lock | bundled Compose file |
| Restore | `pg_restore` into an empty database, start the server. Index and search are included in the backup. | |

The keys for cookies and platform tokens (`DataProtectionKeys`) are part of the database and therefore automatically in every backup.

## Updates

1. Pull the new image, restart the container. Migrations run at startup in one transaction under `pg_advisory_lock`. That way only one instance migrates, even with several instances.
2. Migrations are **forward only** and **additive** within a major version. Columns are only dropped in the next major version.
3. The upgrade guide requires a `pg_dump` beforehand. At startup the server checks whether the database is newer than itself and then refuses to start.
4. A downgrade is only possible via the backup.

## Monitoring

| Signal | Where | Content |
|---|---|---|
| `/health/live` | Kubernetes/Docker | process is alive |
| `/health/ready` | proxy, monitoring | PostgreSQL reachable, migrations up to date, `LISTEN` connected, license readable |
| `/metrics` | Prometheus | ASP.NET and Npgsql defaults plus own metrics (below) |
| Logs | stdout, JSON | one line per request with `traceId`, person (id, not name), space, duration |
| Traces | OTLP, optional | request → module → SQL |

| Metric | Type | What for |
|---|---|---|
| `superdoc_publish_total{status}` | Counter | publications per result |
| `superdoc_publish_duration_seconds` | Histogram | time until visible |
| `superdoc_outbox_pending` | Gauge | is the index backing up? |
| `superdoc_outbox_lag_seconds` | Gauge | age of the oldest open entry |
| `superdoc_search_duration_seconds` | Histogram | search |
| `superdoc_sse_connections` | Gauge | open SSE connections |
| `superdoc_live_connections` | Gauge | open WebSocket connections |
| `superdoc_live_steps_total` | Counter | accepted steps |
| `superdoc_live_behind_total` | Counter | rejected `push` because someone was faster (normal when typing at the same time) |
| `superdoc_live_push_duration_seconds` | Histogram | from accepting a `push` to commit |
| `superdoc_live_checkpoint_lag_seconds` | Gauge | oldest step without a checkpoint, should stay under 30 s |
| `superdoc_edit_conflicts_total` | Counter | how often 409 on `PUT` |
| `superdoc_job_failures_total{job}` | Counter | background jobs |
| `superdoc_license_active_editors` | Gauge | editors against the license |
| `superdoc_blobs_bytes` | Gauge | size of all content |

## Security

| Topic | Measure |
|---|---|
| Transport | TLS at the reverse proxy, `UseForwardedHeaders` only from known proxies, HSTS; TLS to PostgreSQL as well |
| Cookies | `__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`, keys via Data Protection in the database |
| CSRF | `SameSite=Lax` plus the required header `X-SuperDoc: 1` on writing cookie requests |
| WebSocket | `Origin` must be `PublicUrl` (`WebSocketOptions.AllowedOrigins`), otherwise 403. Limits per connection for files, size and rate. |
| Tokens | 32 random bytes, Base62, prefix per kind, stored as SHA-256, compared with `CryptographicOperations.FixedTimeEquals` |
| SQL | parameters only, also in raw SQL (`FromSql` with interpolated parameters, never `FromSqlRaw` with text) |
| Paths | `SpacePath` for every path from requests and packages |
| Raw files (SVG!) | `GET …/raw/…` with `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'`, `X-Content-Type-Options: nosniff`. That way an SVG with a script doesn't run in the server's context. |
| UI | CSP for `index.html`: `script-src 'self'`; visualizations with `<script>` run in a sandboxed iframe (as in the POC) |
| Permissions | 404 instead of 403 when read permission is missing, permission tests before every release |
| Secrets | platform tokens encrypted with `IDataProtector`, OIDC secret and DB password only from the environment |
| Dependencies | `dotnet list package --vulnerable` in CI, SBOM (CycloneDX) and signed image from E4 |
| Container | non-root (user 1654 in the chiseled image), read-only file system (`read_only: true`) |

## License

- File `license.json` with `{ licenseId, customer, edition, maxEditors, validFrom, validUntil, features[] }` and `signature` (ECDSA P-256 over the canonical JSON without `signature`).
- The public key is in the code. It is checked at startup, on upload and daily. **No outbound connection.**
- **Editors** = people who changed something in the last 30 days (live step or `PUT`) or submitted a draft (`EditorActivity`, from the authors of the checkpoints). Reading and following along never count.

| State | Effect |
|---|---|
| no license | trial mode: all features, at most 5 editors, notice for admins |
| valid, under the limit | everything normal |
| over `maxEditors` | notice for admins, **nothing is locked** |
| expired, up to 30 days | notice for all editors |
| expired, after that | writing 402; reading, search and publishing via pipeline keep working |
| feature missing (`scim`, `audit`, `mr-edit`) | endpoints of that feature 402 |
