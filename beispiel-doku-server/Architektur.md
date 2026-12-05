# Architektur

SuperDoc Server ist **ein Prozess** in **einem Docker-Container ohne Zustand** und eine **PostgreSQL-Datenbank**. Alles, was zählt, liegt in PostgreSQL: Rechte, Inhalte mit allen Versionen, Index und Suche. Firmen betreiben PostgreSQL ohnehin, mit eigener Sicherung und eigenem Monitoring. Der Server fügt sich so in ihren Betrieb ein.

## Systemkontext

![Systemkontext](Architektur/systemkontext.viz)

*Gestrichelt = nur mit M9 (Bearbeiten von Repo-Doku mit MR).*

## Container

![Container](Architektur/container.viz)

*Server-Prozess und Outbox-Worker laufen in einem Container. PostgreSQL betreibt der Kunde (eigener Server, verwalteter Dienst oder als zweiter Container in der mitgelieferten Compose-Datei).*

## Technik

| Bereich | Wahl | Paket |
|---|---|---|
| Laufzeit | .NET 11, ASP.NET Core, Minimal APIs | – |
| Datenbank | PostgreSQL ab 16, EF Core 11 | `Npgsql.EntityFrameworkCore.PostgreSQL` |
| Volltext | `tsvector` mit deutschem Stemming, `pg_trgm` für Tippfehler | (in PostgreSQL enthalten) |
| Inhalte und Versionen | eigene Tabellen nach dem Git-Prinzip, Export als `git fast-import`-Strom | – |
| Live-Bearbeitung | WebSockets von ASP.NET Core, Schritte im Format von `@codemirror/collab`, zeilenweiser Diff für `PUT` | eingebaut, `DiffPlex` |
| Schlüssel für Cookies | Data Protection in der Datenbank | `Microsoft.AspNetCore.DataProtection.EntityFrameworkCore` |
| Markdown lesen (Index, Links) | Markdig, nur Analyse, kein Rendern | `Markdig` |
| YAML (`superdoc.yml`) | YamlDotNet | `YamlDotNet` |
| Pakete entpacken | `System.Formats.Tar` + `GZipStream` | – |
| Anmeldung | OIDC + Cookie (BFF), JWT für Skripte, eigene Tokens | `Microsoft.AspNetCore.Authentication.OpenIdConnect`, `…JwtBearer` |
| API-Beschreibung | OpenAPI aus dem Code, Oberfläche mit Scalar | `Microsoft.AspNetCore.OpenApi`, `Scalar.AspNetCore` |
| Validierung | eingebaute Validierung für Minimal APIs (`AddValidation`) | – |
| Cache | `HybridCache`, nur im Speicher | `Microsoft.Extensions.Caching.Hybrid` |
| Hintergrund | `BackgroundService`, Outbox mit `LISTEN/NOTIFY` | – |
| Lizenz prüfen | ECDSA P-256, öffentlicher Schlüssel im Code | `System.Security.Cryptography` |
| Beobachtung | OpenTelemetry (Traces, Metriken), Health Checks, JSON-Logs | `OpenTelemetry.Extensions.Hosting` |
| Tests | xUnit v3, `WebApplicationFactory`, echtes PostgreSQL per Testcontainers | `Microsoft.AspNetCore.Mvc.Testing`, `Testcontainers.PostgreSql` |

<card title=".NET 11 ist STS" tone="warnung">
.NET 11 hat kurzen Support (STS). On-prem-Kunden fragen nach LTS. **.NET 12 (LTS) erscheint im November 2027**, also passend zur Server-Beta (E4, Dez 2027). Plan: mit .NET 11 entwickeln, Server 1.0 auf .NET 12 ausliefern. Deshalb keine Vorschau-Features verwenden, und das Upgrade als eigenen Schritt einplanen.
</card>

## Grundsätze

1. **Der Kern bleibt im Browser.** Parser, Renderer, Komponenten und Editoren sind `@superdoc/core` (TypeScript). Der Server rendert nichts. Er speichert Quelldateien, prüft Rechte, indiziert und sucht.
2. **Gleicher Vertrag wie lokal.** Die Datei-Endpunkte sehen aus wie im POC (`/api/files`, `/api/file`, `/api/rename` …), nur mit Space davor. Die Oberfläche tauscht die Basis-URL.
3. **Eine Stelle für Rechte.** Jeder Zugriff auf Inhalte geht durch `IAccessResolver`. Es gibt keinen zweiten Weg zu den Dateien.
4. **Was nicht sichtbar ist, gibt es nicht.** Fehlt das Leserecht, antwortet der Server mit 404, nie mit 403. Ausnahme: Wer lesen darf, aber nicht schreiben, bekommt beim Schreiben 403.
5. **Text ist die Quelle.** Index und Suche lassen sich jederzeit aus `Files` neu bauen. Sie sind ein Cache, keine Quelle.
6. **Eine Transaktion je Änderung.** Inhalt, Version und der Auftrag an Index und SSE (Outbox) werden zusammen geschrieben. Auch jeder Live-Schritt ist sofort in der Datenbank. Es gibt keinen Zustand außerhalb der Datenbank, nur Caches.
7. **Keine Verbindung nach außen** außer zum Identity-Provider und, mit M9, zur Git-Plattform. Keine Telemetrie, Lizenz wird offline geprüft.

## Entscheidungen

| Frage | Gewählt | Verworfen | Warum |
|---|---|---|---|
| Schnitt | modularer Monolith | Microservices | eine Person, on-prem, ein Container. Module lassen sich später trennen. |
| Datenbank | PostgreSQL, nur diese | SQLite; beide parallel | Kunden betreiben PostgreSQL schon (DBA, Sicherung, Monitoring), sicher in Kubernetes, deutsches Stemming, keine Ein-Schreiber-Grenze, nötig für gehostete Version und Cloud. Zwei Datenbanken wären doppelter Testaufwand für eine Person. |
| Volltext | PostgreSQL `tsvector` + `pg_trgm` | SQLite FTS5, Elasticsearch, Lucene.NET | eingebaut, transaktional mit den Inhalten, findet „Gutschriften“ bei „Gutschrift“ |
| Inhalte | Tabellen nach dem Git-Prinzip: Blobs, Dateien, Revisionen, Änderungssätze | Ordner je Space + Git-Repo daneben | eine Transaktion statt drei Speicher, keine Sperren, Sicherung, Ordner-Tausch und Auto-Commit-Worker. Siehe [Speicher](Architektur/Speicher.md#warum-nicht-ordner-und-git). |
| Git | nur Exportformat (`git fast-import`) | LibGit2Sharp als Speicher | keine native Bibliothek, Export bleibt ohne Umweg möglich |
| Ereignisse | Outbox-Tabelle + `LISTEN/NOTIFY` | Channel im Prozess | geht nach einem Absturz nicht verloren, funktioniert später auch mit mehreren Instanzen |
| Web-Schicht | Minimal APIs mit `MapGroup` | MVC-Controller | weniger Code, Endpunkt-Filter für Rechte, OpenAPI eingebaut |
| Handler | Klassen mit `Handle`-Methode, direkt injiziert | MediatR o. Ä. | weniger Magie, MediatR ist inzwischen kommerziell |
| ORM | EF Core, rohes SQL nur für Suche und Vergleich | nur Dapper | Migrationen und Abfragen ohne Handarbeit |
| Browser-Anmeldung | BFF: Cookie, Tokens bleiben im Server | Token im Browser (SPA + PKCE) | keine Tokens in JavaScript, einfaches Abmelden |
| Rechte | im Speicher berechnet, Cache mit Versionszähler | Tabelle mit fertig berechneten Rechten | Datenmenge klein, Logik an einer Stelle, sofort konsistent |
| Ereignisse an den Browser | Server-Sent Events | SignalR | POC nutzt SSE schon, nur Server → Browser nötig |
| Gleichzeitiges Bearbeiten | live, zentrale Reihenfolge nach dem Verfahren von `@codemirror/collab` | ETag und 409; Sperre; CRDT mit Yjs (`YDotNet` oder Hocuspocus) | wie Google Docs, aber reines .NET ohne native Bibliothek oder zweiten Dienst. Der Server transformiert nie, er prüft nur Versionen. Siehe [Live-Bearbeitung](Architektur/Live-Bearbeitung.md#warum-dieses-verfahren). |
| Transport Live | rohe WebSockets | SignalR | kleines eigenes Protokoll, kein zweites Nachrichtenformat und keine Client-Bibliothek. Verteilung über `NOTIFY`, kein Redis-Backplane nötig. |
| Skalierung | eine Instanz in 1.0, aber ohne Zustand gebaut | sofort mehrere Instanzen | Für Firmen-Doku reicht eine Instanz. Weil alles in PostgreSQL liegt und Ereignisse über `NOTIFY` laufen, ist eine zweite Instanz später nur Konfiguration und Tests. |
| IDs | `Guid.CreateVersion7()` intern, Slug nach außen | Integer-IDs | sortierbar, nicht erratbar. Slugs bleiben beim Verschieben gleich. |

## Bewusst nicht enthalten

- Rendern im Server. Der statische Build (`superdoc build`) bleibt ein Werkzeug der CLI.
- Kommentare. Die Rolle „kommentieren“ gibt es schon, die Funktion kommt mit SuperDoc Cloud.
- Längeres Arbeiten ohne Verbindung. Die Live-Bearbeitung holt kurze Unterbrechungen nach (bis 24 Stunden), echtes Offline-Arbeiten kommt mit SuperDoc Cloud.
- Rechte pro Seite (siehe [Rechte](Architektur/Rechte.md)).
- Mehrere Instanzen hinter einem Lastverteiler (vorbereitet, aber nicht getestet und nicht unterstützt).
- `git clone` und `git push` direkt auf Server-Spaces.
