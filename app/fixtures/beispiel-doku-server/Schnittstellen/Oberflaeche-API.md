# Oberflächen-API

Endpunkte für die Vue-App. Anmeldung per Cookie. Die Datei-Endpunkte entsprechen dem POC (`app/server/docsApi.ts`), nur mit `/api/spaces/{space}` davor.

## Anmeldung und Person

| # | Methode | Pfad | Rolle | Antwort | Schritt |
|---|---|---|---|---|---|
| 1 | GET | `/auth/login?returnUrl=` | – | 302 zum Identity-Provider | S2 |
| 2 | POST | `/auth/logout` | angemeldet | 302 zum Abmelden beim IdP | S2 |
| 3 | GET | `/api/me` | angemeldet | `{ id, name, email, isSystemAdmin, groups[], license: { editorLimitReached } }` | S2 |
| 4 | GET | `/api/me/keybindings` | angemeldet | `{ bindings[] }` wie im POC, aber in `UserSettings` statt `~/.config` | S2 |
| 5 | PUT | `/api/me/keybindings` | angemeldet | `{ ok }` | S2 |

`/signin-oidc` und `/signout-callback-oidc` stellt die OIDC-Middleware bereit, sie zählen nicht mit.

## Navigation

| # | Methode | Pfad | Rolle | Antwort | Schritt |
|---|---|---|---|---|---|
| 6 | GET | `/api/nav` | angemeldet | Baum aller **sichtbaren** Spaces: `[{ slug, name, kind, hasOwnAccess, role, children[] }]` | S3 |
| 7 | GET | `/api/resolve?link=space:retoure-api/Gutschrift.md` | angemeldet | `{ space, path, title }` oder 404 | S6 |

*`hasOwnAccess` markiert im Baum, wo ein Space mit eigenen Rechten beginnt (Regel 4 im Konzept). Unsichtbare Zwischen-Spaces fallen weg, ihre sichtbaren Kinder rücken nach oben.*

## Dateien eines Space

| # | Methode | Pfad | Rolle | Anfrage | Antwort | Schritt |
|---|---|---|---|---|---|---|
| 8 | GET | `/api/spaces/{space}/files` | Lesen | – | `{ root, files: [{ path, type }] }` wie POC, dazu `{ kind, readOnly, editUrl }` | S3 |
| 9 | GET | `/api/spaces/{space}/file?path=&rev=` | Lesen | `rev` optional (Revisions-Id) | aktueller Text inklusive Live-Schritten, `ETag` | S3 |
| 10 | PUT | `/api/spaces/{space}/file?path=` | Bearbeiten | Text oder Rohdatei, `If-Match` oder `If-None-Match: *`. Der Editor nutzt dafür nur noch das Anlegen, Änderungen laufen über Endpunkt 20. | `{ ok }`, `ETag` | S3 |
| 11 | DELETE | `/api/spaces/{space}/file?path=` | Bearbeiten | – | `{ ok }` (Datei oder Ordner) | S3 |
| 12 | POST | `/api/spaces/{space}/rename` | Bearbeiten | `{ from, to }` | `{ ok }` | S3 |
| 13 | POST | `/api/spaces/{space}/mkdir` | Bearbeiten | `{ path }` | `{ ok }` | S3 |
| 14 | GET | `/api/spaces/{space}/raw/{**path}` | Lesen | – | Rohdatei mit MIME-Typ, `ETag`, `Cache-Control: private, max-age=60` | S3 |

Schreibende Endpunkte gelten nur für Spaces der Art `Server` und `Draft` (sonst 409 `read-only-space`). Umbenennen von Seiten mit Anpassen der Links bleibt Aufgabe der Oberfläche (`src/core/ops.ts`): Sie schickt mehrere `PUT` und ein `rename`. Ein eigener Sammel-Endpunkt ist erst nötig, wenn das zu langsam wird.

## Versionen, Links, Vergleich

| # | Methode | Pfad | Rolle | Antwort | Schritt |
|---|---|---|---|---|---|
| 15 | GET | `/api/spaces/{space}/history?path=&limit=&cursor=` | Lesen | ohne `path`: Änderungssätze `{ items: [{ changeSet, at, author, kind, message, sourceCommit?, files }] }`; mit `path`: Revisionen `{ items: [{ revision, changeSet, at, author, deleted, previousPath? }] }`, jeweils mit `nextCursor` | S10 |
| 16 | GET | `/api/spaces/{space}/backlinks?path=` | Lesen | `[{ space, path, title, kind: link/embed }]`, nur aus sichtbaren Spaces | S6 |
| 17 | GET | `/api/spaces/{space}/compare?with={otherSpace}` | Lesen (beide) | `[{ path, status: added/removed/changed }]`. Inhalte holt die Oberfläche selbst, der visuelle Diff läuft im Browser. | S10 |

## Suche, Ereignisse und Live-Bearbeitung

| # | Methode | Pfad | Rolle | Antwort | Schritt |
|---|---|---|---|---|---|
| 18 | GET | `/api/search?q=&space=&limit=` | angemeldet | `[{ space, spaceName, path, title, snippet }]`, `space` grenzt auf einen Space und seine Unter-Spaces ein | S6 |
| 19 | GET | `/api/events?spaces=a,b` | angemeldet | SSE-Strom für Baum und Spaces, siehe unten | S3 |
| 20 | GET | `/api/live` | angemeldet, je Datei Lesen bzw. Bearbeiten | WebSocket für die Live-Bearbeitung. Protokoll: [Live-Bearbeitung](../Architektur/Live-Bearbeitung.md#protokoll) | S9 |

*Zwei Kanäle mit klarer Aufgabe: SSE meldet, dass sich im Space etwas geändert hat (Baum, Veröffentlichungen, Rechte). Der WebSocket trägt die Schritte der Dateien, die gerade offen sind. Ein Tab öffnet den WebSocket erst, wenn er eine Datei eines Server-Space oder Entwurfs zeigt.*

## Entwürfe für Repo-Spaces (M9)

| # | Methode | Pfad | Rolle | Antwort | Schritt |
|---|---|---|---|---|---|
| 21 | POST | `/api/spaces/{space}/drafts` | Bearbeiten | `{ draftSpace: "retoure-api~edit-k3x9" }`. Danach normale Datei-Endpunkte auf dem Entwurf. | S11 |
| 22 | POST | `/api/spaces/{draftSpace}/submit` | Besitzer | `{ title, description }` → `{ changeRequestUrl }` | S11 |

Einen Entwurf verwerfen ist `DELETE /api/v1/spaces/{draftSpace}` (Verwaltungs-API).

## Ereignisse (SSE)

```text
event: file
data: {"space":"retoure","event":"change","path":"Ablauf.md","own":false,"by":"Cem Yılmaz"}

event: space
data: {"space":"retoure-api","event":"published","changeSet":"0193a2ff-…","sourceCommit":"3f9c2e1"}

event: nav
data: {"reason":"access-changed"}

: ping                                   ← alle 25 s, hält Proxys offen
```

- `event` für Dateien heißt wie im POC (`add`, `change`, `unlink`, `addDir`, `unlinkDir`).
- `own` ist `true`, wenn die Änderung aus derselben Browser-Sitzung kam (Kopf `X-SuperDoc-Client` beim Schreiben). Der POC rät das heute über ein Zeitfenster.
- Quelle ist der Outbox-Worker (`ContentChanged` u. a.), nicht der Schreibweg selbst. So kommen auch Änderungen aus einer zweiten Instanz an.
- Jede Verbindung filtert mit `GetVisibleSpacesAsync`. Ändert sich `AccessVersion`, rechnet der Hub die Sichtbarkeit neu und schickt `nav`.
- Keine Wiederholung verpasster Ereignisse. Nach einem Abbruch lädt die Oberfläche die Dateiliste neu.
