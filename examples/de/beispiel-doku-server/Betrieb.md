# Betrieb

Ein Server-Container **ohne Zustand**, eine PostgreSQL-Datenbank, ein Reverse Proxy davor. Läuft auch **ohne Internet**: Das Image lässt sich als Datei übertragen, die Lizenz wird offline geprüft, es gibt keine Telemetrie.

![Ziele](Betrieb/lagebild.viz)

## Verteilung

![Verteilung](Betrieb/verteilung.viz)

PostgreSQL kommt auf einem von zwei Wegen:

| Weg | Für wen |
|---|---|
| **Vorhandene PostgreSQL des Kunden** (eigener Server, Kubernetes-Operator, verwalteter Dienst) | Firmen mit DB-Team. Bevorzugt, weil Sicherung und Monitoring schon da sind. |
| **Mitgelieferte Compose-Datei** mit `postgres:17` als zweitem Container | kleine Firmen, Tests, Design-Partner |

## Reverse Proxy

Der Proxy muss WebSockets durchreichen und darf ruhige Verbindungen nicht nach 60 Sekunden schließen. Beispiel für nginx:

```nginx
location /api/live {
    proxy_pass http://superdoc:8080;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 1h;                 # Ping kommt alle 25 s, Timeout nur als Grenze
}
location /api/events {                     # SSE: nicht puffern
    proxy_pass http://superdoc:8080;
    proxy_buffering off;
    proxy_read_timeout 1h;
}
```

Traefik und die gängigen Kubernetes-Ingress-Controller reichen WebSockets ohne eigene Einstellung durch. `/health/ready` prüft das nicht. Die Installationsanleitung enthält deshalb einen Test mit zwei Browsern.

## Docker

```dockerfile
# Oberfläche bauen
FROM node:24-alpine AS web
WORKDIR /web
COPY app/package*.json ./
RUN npm ci
COPY app/ .
RUN npm run build                       # → dist/

# Server bauen
FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
WORKDIR /src
COPY server/ .
RUN dotnet publish src/SuperDoc.Server -c Release -o /out
COPY --from=web /web/dist /out/wwwroot

# Laufzeit: chiseled = ohne Shell und Paketmanager, Benutzer ohne Root, kein Volume
FROM mcr.microsoft.com/dotnet/aspnet:11.0-noble-chiseled
WORKDIR /app
COPY --from=build /out .
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "SuperDoc.Server.dll"]
```

*Ohne native Bibliotheken (kein LibGit2Sharp, kein SQLite) läuft das chiseled-Image ohne Sonderfälle. Npgsql ist reines .NET.*

```yaml
# docker-compose.yml, mitgeliefert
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

## Anforderungen an PostgreSQL

| Punkt | Anforderung |
|---|---|
| Version | 16, 17 oder 18 (in CI gegen alle drei getestet) |
| Erweiterung | `pg_trgm` (in jeder Standard-Installation enthalten). Die Migration legt sie an. Darf der Datenbanknutzer das nicht, legt das DB-Team sie einmal vorher an. |
| Rechte | eigener Nutzer, Besitzer der Datenbank `superdoc`. Kein Superuser. |
| Verbindung | TLS empfohlen (`SSL Mode=VerifyFull`), Pool im Server (Standard 50 Verbindungen) |
| Textsuche | Konfiguration `german` (Standard in PostgreSQL) |
| PgBouncer | möglich im Session-Modus. Im Transaktions-Modus gehen `LISTEN/NOTIFY` und Advisory Locks nicht, dann zweite, direkte Verbindung für Outbox-Worker und Live-Bearbeitung (`ConnectionStrings:SuperDocListen`). |

## Konfiguration

Alles über `appsettings.json` oder Umgebungsvariablen (`SUPERDOC__Abschnitt__Schlüssel`). Beim Start prüft `ValidateOnStart` jede Einstellung. Fehlt etwas, startet der Server nicht und sagt, was fehlt.

| Schlüssel | Pflicht | Voreinstellung | Bedeutung |
|---|---|---|---|
| `ConnectionStrings:SuperDoc` | ja | – | Verbindung zu PostgreSQL |
| `ConnectionStrings:SuperDocListen` | – | wie oben | direkte Verbindung für `LISTEN` (Outbox, Live), wenn ein PgBouncer im Transaktions-Modus davor steht |
| `PublicUrl` | ja | – | Adresse, unter der Personen den Server erreichen (Redirects, CI-Vorlagen, Links) |
| `Oidc:Authority` | ja | – | Aussteller des IdP |
| `Oidc:ClientId`, `Oidc:ClientSecret` | ja | – | OIDC-Client |
| `Oidc:Scopes` | – | `openid profile email` | weitere z. B. `groups` |
| `Oidc:GroupsClaim` | – | `groups` | Claim mit den Gruppen |
| `Oidc:AdminGroup` | – | – | Gruppe der Systemadmins |
| `Oidc:ApiAudience` | – | – | Audience für JWT von Skripten; leer = JWT aus |
| `Bootstrap:AdminEmail` | – | – | erste Person mit dieser E-Mail wird Systemadmin |
| `Content:MaxFileBytes` | – | `2097152` | siehe Speicher → Grenzen |
| `Content:EditSessionIdle` | – | `00:10:00` | Pause, nach der eine Bearbeitungssitzung als Version abgeschlossen ist |
| `Live:CheckpointIdle`, `Live:CheckpointMax` | – | `00:00:03`, `00:00:30` | wann Schritte zu einem Checkpoint werden |
| `Live:StepRetention` | – | `1.00:00:00` | wie lange Schritte nach dem Checkpoint zum Nachholen bleiben |
| `Live:MaxPeoplePerFile` | – | `50` | Personen je Datei |
| `Publishing:MaxPackageBytes` | – | `52428800` | |
| `Publishing:PreviewTtl` | – | `14.00:00:00` | |
| `Search:Language` | – | `german` | Textsuche-Konfiguration von PostgreSQL |
| `Audit:RetentionDays` | – | `730` | |
| `Telemetry:OtlpEndpoint` | – | – | OpenTelemetry-Export, leer = aus |
| `ForwardedHeaders:KnownProxies` | – | – | IPs des Reverse Proxy |

Die Lizenz liegt in der Datenbank (Tabelle `License`), hochgeladen über `PUT /api/v1/license`.

## Sicherung und Wiederherstellung

**Sicherung = Datenbanksicherung.** Der Container hat nichts, was gesichert werden müsste.

| Weg | Wie | Wann |
|---|---|---|
| Sicherung des DB-Teams | Point-in-Time-Recovery (WAL-Archiv, pgBackRest, Barman) oder Snapshots des verwalteten Dienstes | bevorzugt |
| `pg_dump` | `pg_dump -Fc superdoc > superdoc.dump` nachts, konsistent ohne Sperre | mitgelieferte Compose-Datei |
| Wiederherstellen | `pg_restore` in eine leere Datenbank, Server starten. Index und Suche sind in der Sicherung enthalten. | |

Die Schlüssel für Cookies und Plattform-Tokens (`DataProtectionKeys`) sind Teil der Datenbank und damit automatisch in jeder Sicherung.

## Updates

1. Neues Image ziehen, Container neu starten. Migrationen laufen beim Start in einer Transaktion unter `pg_advisory_lock`. So migriert auch bei mehreren Instanzen nur eine.
2. Migrationen sind **nur vorwärts** und **additiv** innerhalb einer Hauptversion. Spalten entfallen erst in der nächsten Hauptversion.
3. Die Upgrade-Anleitung verlangt vorher ein `pg_dump`. Der Server prüft beim Start, ob die Datenbank neuer ist als er selbst, und verweigert dann den Start.
4. Ein Downgrade geht nur über die Sicherung.

## Beobachten

| Signal | Wo | Inhalt |
|---|---|---|
| `/health/live` | Kubernetes/Docker | Prozess lebt |
| `/health/ready` | Proxy, Monitoring | PostgreSQL erreichbar, Migrationen aktuell, `LISTEN` verbunden, Lizenz lesbar |
| `/metrics` | Prometheus | ASP.NET- und Npgsql-Standard plus eigene Metriken (unten) |
| Logs | stdout, JSON | eine Zeile je Anfrage mit `traceId`, Person (Id, nicht Name), Space, Dauer |
| Traces | OTLP, optional | Anfrage → Modul → SQL |

| Metrik | Typ | Wofür |
|---|---|---|
| `superdoc_publish_total{status}` | Counter | Veröffentlichungen je Ergebnis |
| `superdoc_publish_duration_seconds` | Histogram | Dauer bis sichtbar |
| `superdoc_outbox_pending` | Gauge | staut sich der Index? |
| `superdoc_outbox_lag_seconds` | Gauge | Alter des ältesten offenen Eintrags |
| `superdoc_search_duration_seconds` | Histogram | Suche |
| `superdoc_sse_connections` | Gauge | offene SSE-Verbindungen |
| `superdoc_live_connections` | Gauge | offene WebSocket-Verbindungen |
| `superdoc_live_steps_total` | Counter | angenommene Schritte |
| `superdoc_live_behind_total` | Counter | abgelehnte `push`, weil jemand schneller war (normal bei gleichzeitigem Tippen) |
| `superdoc_live_push_duration_seconds` | Histogram | Annehmen eines `push` bis Commit |
| `superdoc_live_checkpoint_lag_seconds` | Gauge | ältester Schritt ohne Checkpoint, sollte unter 30 s bleiben |
| `superdoc_edit_conflicts_total` | Counter | wie oft 409 beim `PUT` |
| `superdoc_job_failures_total{job}` | Counter | Hintergrund-Jobs |
| `superdoc_license_active_editors` | Gauge | Bearbeiter gegen Lizenz |
| `superdoc_blobs_bytes` | Gauge | Größe aller Inhalte |

## Sicherheit

| Thema | Maßnahme |
|---|---|
| Transport | TLS am Reverse Proxy, `UseForwardedHeaders` nur von bekannten Proxys, HSTS; TLS auch zu PostgreSQL |
| Cookies | `__Host-`, `Secure`, `HttpOnly`, `SameSite=Lax`, Schlüssel per Data Protection in der Datenbank |
| CSRF | `SameSite=Lax` plus Pflicht-Kopf `X-SuperDoc: 1` bei schreibenden Cookie-Anfragen |
| WebSocket | `Origin` muss `PublicUrl` sein (`WebSocketOptions.AllowedOrigins`), sonst 403. Grenzen je Verbindung für Dateien, Größe und Rate. |
| Tokens | 32 Byte Zufall, Base62, Präfix je Art, gespeichert als SHA-256, Vergleich mit `CryptographicOperations.FixedTimeEquals` |
| SQL | nur Parameter, auch in rohem SQL (`FromSql` mit interpolierten Parametern, nie `FromSqlRaw` mit Text) |
| Pfade | `SpacePath` für jeden Pfad aus Anfragen und Paketen |
| Rohdateien (SVG!) | `GET …/raw/…` mit `Content-Security-Policy: sandbox; default-src 'none'; style-src 'unsafe-inline'`, `X-Content-Type-Options: nosniff`. Ein SVG mit Skript läuft so nicht im Kontext des Servers. |
| Oberfläche | CSP für `index.html`: `script-src 'self'`; Visualisierungen mit `<script>` laufen im Sandbox-iframe (wie im POC) |
| Rechte | 404 statt 403 bei fehlendem Leserecht, Rechte-Tests vor jedem Release |
| Geheimnisse | Plattform-Tokens mit `IDataProtector` verschlüsselt, OIDC-Secret und DB-Passwort nur aus der Umgebung |
| Abhängigkeiten | `dotnet list package --vulnerable` im CI, SBOM (CycloneDX) und signiertes Image ab E4 |
| Container | ohne Root (Benutzer 1654 im chiseled-Image), Dateisystem nur lesbar (`read_only: true`) |

## Lizenz

- Datei `license.json` mit `{ licenseId, customer, edition, maxEditors, validFrom, validUntil, features[] }` und `signature` (ECDSA P-256 über das kanonische JSON ohne `signature`).
- Der öffentliche Schlüssel ist im Code. Geprüft wird beim Start, beim Hochladen und täglich. **Keine Verbindung nach außen.**
- **Bearbeiter** = Personen, die in den letzten 30 Tagen etwas geändert (Live-Schritt oder `PUT`) oder einen Entwurf eingereicht haben (`EditorActivity`, aus den Autoren der Checkpoints). Lesen und Mitlesen zählen nie.

| Zustand | Wirkung |
|---|---|
| ohne Lizenz | Testbetrieb: alle Funktionen, höchstens 5 Bearbeiter, Hinweis für Admins |
| gültig, unter dem Limit | alles normal |
| über `maxEditors` | Hinweis für Admins, **nichts wird gesperrt** |
| abgelaufen, bis 30 Tage | Hinweis für alle Bearbeiter |
| abgelaufen, danach | Schreiben 402, Lesen, Suche und Veröffentlichen per Pipeline laufen weiter |
| Funktion fehlt (`scim`, `audit`, `mr-edit`) | Endpunkte dieser Funktion 402 |
