# Schnittstellen

Der Server hat vier Gruppen von Endpunkten. Alle stehen in der OpenAPI-Beschreibung unter `/openapi/v1.json`, lesbar unter `/docs`.

| Gruppe | Präfix | Wer ruft auf | Anmeldung | Seite | Anzahl |
|---|---|---|---|---|---|
| Oberfläche | `/api/…`, `/auth/…` | Browser (Vue-App) | Cookie | [Oberflächen-API](Schnittstellen/Oberflaeche-API.md) | 22 |
| Verwaltung und Veröffentlichen | `/api/v1/…`, `/ci/…` | Skripte, Terraform, CI, Admin-Oberfläche | Bearer-Token oder Cookie | [Verwaltungs-API](Schnittstellen/Verwaltungs-API.md), [Veröffentlichen](Schnittstellen/Veroeffentlichen-API.md) | 41 + 5 |
| SCIM 2.0 | `/scim/v2/…` | Identity-Provider | Bearer (SCIM-Token) | [Verwaltungs-API → SCIM](Schnittstellen/Verwaltungs-API.md#scim-20) | 12 |
| Betrieb | `/health/…`, `/metrics`, `/openapi`, `/docs` | Monitoring, Menschen | keine (intern) | [Betrieb](Betrieb.md) | 4 |

## Konventionen

| Thema | Regel |
|---|---|
| Format | JSON, `camelCase`, Zeiten als ISO 8601 in UTC (`2027-03-01T09:15:00Z`) |
| Space im Pfad | **Slug** (`retoure-api`), nicht die Id. Die Verwaltungs-API nimmt beides (`{idOrSlug}`). |
| Dateipfad | als Query-Parameter `path=` (wie im POC), bei Rohdateien als Pfadrest `raw/{**path}` |
| Text-Inhalte | `GET /file` liefert `text/plain; charset=utf-8`, `PUT /file` nimmt Rohtext. Kein JSON-Umschlag, wie im POC. |
| Seiten | `?limit=` (Standard 50, höchstens 200) und `?cursor=` (undurchsichtig). Antwort `{ items, nextCursor }` |
| Ändern | `PATCH` mit JSON Merge Patch (`application/merge-patch+json`) |
| Nebenläufigkeit | Dateien im Editor: Live-Schritte mit Version über WebSocket, keine Konflikte. Dateien per API: `ETag` / `If-Match`. Spaces: `etag` im JSON, `If-Match` beim `PATCH` und `move` |
| Idempotenz | `PUT` und `DELETE` sind idempotent. `POST /api/v1/publish` erkennt doppelte Uploads am Quell-Commit. |
| Versionierung | `/api/v1/` für die öffentliche API. Die Oberflächen-API ist intern und ändert sich mit der Oberfläche. |
| Rate Limits | Suche 10/s je Person, Veröffentlichen 30/min je Token, Anmeldung 10/min je IP. Antwort 429 mit `Retry-After`. |
| CSRF | Cookie-Anfragen mit `POST/PUT/PATCH/DELETE` brauchen den Kopf `X-SuperDoc: 1`. Bearer-Anfragen nicht. |

## Fehler

Alle Fehler sind **ProblemDetails** (RFC 9457) mit einem festen `type`, den die Oberfläche auswertet:

```json
{
  "type": "https://superdoc.dev/problems/edit-conflict",
  "title": "Die Seite wurde inzwischen geändert.",
  "status": 409,
  "detail": "Cem Yılmaz hat Architektur.md um 10:42 gespeichert.",
  "currentEtag": "\"sha256-9f2c…\"",
  "traceId": "00-4bf9…-01"
}
```

| `type` | Status | Wann |
|---|---|---|
| `invalid-path` | 400 | Pfad ungültig oder außerhalb des Space |
| `validation` | 400 | Eingabe ungültig, `errors` je Feld |
| `unauthenticated` | 401 | nicht angemeldet (Browser: Umleitung nur bei `/auth/login`, API immer 401) |
| `forbidden` | 403 | Space sichtbar, aber Rolle zu klein |
| `not-found` | 404 | gibt es nicht **oder** nicht sichtbar. Beides sieht gleich aus. |
| `read-only-space` | 409 | Schreiben in Repo- oder Vorschau-Space |
| `edit-conflict` | 409 | If-Match passt nicht (nur `PUT`, nicht im Live-Editor) |
| `exists` | 409 | Ziel beim Umbenennen oder Anlegen existiert |
| `precondition-required` | 428 | If-Match fehlt |
| `too-large` | 413 | Datei oder Paket zu groß |
| `license` | 402 | Funktion nicht in der Lizenz oder Lizenz abgelaufen (nie beim Lesen) |
| `rate-limited` | 429 | zu viele Anfragen |

## Anmeldearten

| Art | Kopf | Erkennt man an | Für |
|---|---|---|---|
| Cookie | `Cookie: __Host-superdoc=…` | Cookie vorhanden | Browser |
| OIDC-Access-Token | `Authorization: Bearer eyJ…` | JWT, Aussteller = konfigurierter IdP | Skripte mit Firmen-Login, Terraform |
| API-Token | `Authorization: Bearer sda_…` | Präfix `sda_` | Automatisierung im Namen einer Person |
| Veröffentlichungs-Token | `Authorization: Bearer sdp_…` | Präfix `sdp_` | CI: nur Veröffentlichen für einen Space |
| SCIM-Token | `Authorization: Bearer sds_…` | Präfix `sds_` | Identity-Provider, nur `/scim/v2` |

Ein **Policy-Scheme** (`AddPolicyScheme`) wählt anhand von Kopf und Präfix den passenden Handler. Die eigenen Tokens prüft ein `AuthenticationHandler`, der den SHA-256 des Tokens in der Datenbank sucht.

## Was sich für die Oberfläche ändert

Die Oberfläche (`app/src/core/store.ts`) spricht heute mit `/api/files`, `/api/file` usw. Für den Server ändert sich wenig:

1. Basis-URL je Space: `/api/spaces/{space}` davor. Ein lokaler Space heißt im POC einfach `local`.
2. **Live-Client im Store:** Änderungen gehen als Schritte über `/api/live` statt per `PUT`. `setText` vergleicht zeilenweise, Undo nimmt nur eigene Änderungen zurück. Details: [Live-Bearbeitung → Im Browser](Architektur/Live-Bearbeitung.md#im-browser).
3. Änderungen kommen über `/api/events` (SSE) statt über den Vite-HMR-Kanal.
4. Neu: Space-Baum (`/api/nav`), Suche, Backlinks, Versionen, Anmeldung, Cursor anderer Personen.
