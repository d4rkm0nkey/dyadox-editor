# Umsetzung

Elf Schritte. Nach **jedem** Schritt läuft der Server, und ein Abnahmetest zeigt, dass der Schritt fertig ist. Die Zeiten folgen den Etappen E3–E5 der Roadmap (nebenberuflich, grob). Wer früher anfängt, verschiebt alles nach vorn. Die Reihenfolge bleibt.

![Zeitplan](Umsetzung/zeitplan.viz)

Wie man Schritt S1 konkret beginnt: [Erste Schritte](Umsetzung/Erste-Schritte.md).

## Die Schritte

| Schritt | Inhalt | Endpunkte | Fertig, wenn … |
|---|---|---|---|
| **S1 Gerüst** | Lösung und Projekte, `Program.cs` mit Modulen als leere Hüllen, `AppDbContext` mit Npgsql, erste Migration, Migrationen beim Start unter Advisory Lock, `SpacePath`, ProblemDetails, Health, OpenAPI, SPA aus `wwwroot`, Dockerfile, Compose mit PostgreSQL und Keycloak, Testcontainers, CI | `/health/*`, `/openapi`, `/docs`, SPA | `docker compose up` startet, `/health/ready` ist grün, die Oberfläche lädt (noch ohne Daten) |
| **S2 Anmeldung** | OIDC + Cookie, `ICurrentUser`, Personen und Gruppen aus Claims, Admin-Gruppe, Development-Modus, Tastenkürzel | Oberfläche 1–5, Verwaltung 17–21 | Anmeldung mit Keycloak (docker-compose für Entwicklung), `/api/me` zeigt Gruppen, Abmelden beendet auch die IdP-Sitzung |
| **S3 Spaces und Inhalte** | `Spaces`, Baum, Server-Spaces anlegen, `DbContentStore` (Blobs, Files, Revisionen, Bearbeitungssitzungen, ETag, If-Match), Outbox mit `LISTEN/NOTIFY`, SSE-Hub, Oberfläche auf `/api/spaces/{space}` umstellen | Oberfläche 6, 8–14, 19; Verwaltung 1–4, 6–8 | Die Oberfläche bearbeitet einen Server-Space wie heute lokal (noch mit `PUT`), zwei Browser sehen die Änderungen des anderen im Baum, Konflikt ergibt 409 |
| **S4 Rechte** | `RoleAssignments`, `AccessSnapshot`, `AccessResolver`, `RequireSpaceRole`, 404-Regel, Sichtbarkeit im Baum und in SSE, Umhängen mit Vorschau | Verwaltung 5, 13–16, 20 | Alle Zeilen der [Rechte-Tests](Architektur/Rechte.md#rechte-tests-pflicht-vor-jedem-release) außer Suche sind grün, Architekturtest „jeder Endpunkt hat Rechte“ ist grün |
| **S5 Veröffentlichen** | Repo-Spaces, Veröffentlichungs-Token, `PackageReader` (im Speicher), `ReplaceAllAsync` in einer Transaktion, `superdoc.yml`, Policies, CI-Vorlage, CLI-Befehl `superdoc publish` (Node) | Verwaltung 9, 10, 12, 28–30; Veröffentlichen 42, 43, 45, 46 | Drei Repos veröffentlichen aus GitLab CI, „Im Repo bearbeiten“ führt zur richtigen Datei, Zip-Slip- und Symlink-Pakete werden abgelehnt |
| **S6 Index und Suche** | `IndexWorker`, `MarkdownExtractor` (Markdig), `Pages` mit generierter `tsvector`-Spalte, `pg_trgm`, Suche mit Rechtefilter, Vorschläge beim Tippen, Backlinks, `space:`-Links, Reindex | Oberfläche 7, 16, 18; Verwaltung 38 | **Abnahme M7 (Suche):** Die Suche findet Inhalte aus allen drei Repos; eine Person ohne Rechte an `Technik` sieht dort weder Seiten noch Treffer |
| **S7 Verwaltungs-API und Audit** | Gruppen per API, API-Tokens, Audit-Log mit Abfrage, System-Info, OpenAPI vollständig beschrieben, Admin-Seiten in der Oberfläche | Verwaltung 22–27, 31–34, 37 | Ein Skript legt Space, Gruppe, Rolle und Token nur über die API an; jede Änderung steht im Audit |
| **S8 Lizenz und Auslieferung** | `LicenseVerifier`, Bearbeiter zählen, Zustände, Signier-Werkzeug (eigenes kleines Konsolenprogramm, nicht im Image), Image signieren, Installationsanleitung offline, Backup-Befehl | Verwaltung 35, 36 | Installation nach Anleitung ohne Internet auf einer frischen VM, abgelaufene Lizenz sperrt Schreiben, nicht Lesen. **M7 fertig.** |
| **S9 Live-Bearbeitung** | `DocSteps`, `HeadVersion` und `CheckpointVersion`, `TextChanges` mit Testfällen aus `@codemirror/state`, WebSocket `/api/live` mit Origin-Prüfung, `LiveHub` über `NOTIFY`, Anwesenheit, `CheckpointWorker`, Änderungssätze mit mehreren Autoren, `PUT` als Schritt. Oberfläche: Live-Client im Store, zeilenweiser Diff in `setText`, Undo nur für eigene Änderungen, fremde Cursor. | Oberfläche 20 | Zwei Browser tippen gleichzeitig im selben Absatz und sehen nach weniger als 150 ms denselben Text. Ein dritter Browser ist zwei Minuten offline und holt ohne Verlust auf. Der Konvergenztest ist grün. |
| **S10 Versionen, Vorschau, SCIM** | Verlauf je Seite und Space, alte Stände, Export als `git fast-import`-Strom, Blob-Aufräumen, Vorschau-Spaces, Vergleich, Aufräum-Jobs, SCIM 2.0, GitLab-Wiki-Import als Beispiel-Pipeline | Oberfläche 15, 17; Verwaltung 11; Veröffentlichen 44; SCIM 1–12 | **Abnahme M8:** Ein Fachbereich pflegt seinen Space im Browser, zwei Personen gleichzeitig in derselben Seite, mit Versionen, ein Reviewer sieht im visuellen Diff den neuen Knoten im C4-Diagramm, Entra ID deaktiviert eine Person per SCIM |
| **S11 Entwürfe und MR** | Entwürfe als Space-Art, `IGitPlatform` für GitLab, danach GitHub, Plattform-Verbindung je Space, `DraftStateJob` | Oberfläche 21, 22; Verwaltung 39–41 | **Abnahme M9:** Eine Person ohne Git-Wissen ändert eine Seite eines Repo-Space im Browser, daraus entsteht ein MR mit ihr als Autorin |

## Reihenfolge innerhalb eines Schritts

Für jede Funktion dieselbe Reihenfolge, damit nichts vergessen wird:

1. **Test zuerst** für den Abnahmefall (API-Test mit `WebApplicationFactory`).
2. Tabelle und Migration (`dotnet ef migrations add S3_Spaces`).
3. Fachlogik als reine Klasse ohne ASP.NET (z. B. `AccessSnapshot`), mit Unit-Tests.
4. Handler: lädt, ruft Fachlogik, speichert, veröffentlicht Ereignisse.
5. Endpunkt: Route, `RequireSpaceRole`, Validierung, `TypedResults`, OpenAPI-Beschreibung.
6. Audit-Eintrag, wenn Rechte, Spaces oder Tokens betroffen sind.
7. Metrik und Log-Zeile, wenn es ein Hintergrundweg ist.

## Tests

| Art | Werkzeug | Was | Anteil |
|---|---|---|---|
| Unit | xUnit v3 | `SpacePath`, `AccessSnapshot`, FTS-Übersetzer, `MarkdownExtractor`, `LinkResolver`, `LicenseVerifier`, `superdoc.yml` | viele, schnell |
| API | `WebApplicationFactory`, ein PostgreSQL-Container je Testlauf (Testcontainers), je Testklasse eine Datenbank aus einer migrierten Vorlage (`CREATE DATABASE … TEMPLATE`), Test-Anmeldung per Kopf | jeder Endpunkt: Erfolg, 401, 403/404, Validierung | Hauptteil |
| Sicherheit | eigene Klasse `Security/` | Rechte-Matrix, Pfad-Ausbrüche, Zip-Slip, Symlinks, SVG-Header, CSRF-Kopf, Token-Widerruf | Pflicht vor Release |
| Konvergenz | Node-Skript mit `@codemirror/collab` simuliert drei Browser mit zufälligen Änderungen, Verzögerungen und Abbrüchen gegen den echten Server. Am Ende haben alle denselben Text, und er gleicht dem Checkpoint. | Live-Bearbeitung darf nie Text verlieren | vor jedem Release |
| Export | Test erzeugt Änderungssätze, exportiert, spielt mit `git fast-import` ein und vergleicht Stand und Verlauf | Export ist ein Versprechen an Kunden | wenige |
| Architektur | Reflection über `EndpointDataSource` und Assembly | jeder Endpunkt hat eine Rechte-Angabe; Module greifen nicht auf fremde `internal`-Typen zu | wenige |
| Ende zu Ende | Playwright gegen `docker compose` mit PostgreSQL und Keycloak | Anmelden, Seite bearbeiten, Veröffentlichen per CLI, Suchen | wenige, nachts |
| Last | k6 | Lesen, Suche, Veröffentlichen gegen die Ziele aus [Betrieb](Betrieb.md) | vor Beta und 1.0 |

Test-Anmeldung: Ein `TestAuthHandler` liest `X-Test-User: ben; groups=customer-service` und ist nur in der Test-Fabrik registriert. So lassen sich alle Personen aus dem Rechte-Beispiel ohne IdP prüfen.

## Definition of Done (je Schritt)

- Abnahmetest grün, alle bisherigen Tests grün.
- OpenAPI beschreibt neue Endpunkte mit Beispiel und Fehlern.
- Rechte-Matrix um neue Endpunkte ergänzt.
- Diese Doku angepasst: Endpunkt-Tabelle, Datenmodell, Ablauf. Die Doku wird mit dem Server per `superdoc publish` veröffentlicht. Der Server dokumentiert sich selbst.
- Docker-Image baut und startet mit leerer Datenbank und mit der Datenbank des vorigen Schritts (Migration).

## Risiken

| Risiko | Wirkung | Gegenmaßnahme |
|---|---|---|
| Datenbank wächst durch Revisionen und Blobs | Platz, langsamere Sicherung | Deduplizierung über Hash, Revisionen je Sitzung statt je Speicherung, Blob-Aufräumen, Metrik `superdoc_blobs_bytes`. Später optional: alte Revisionen ausdünnen. |
| Live-Abgleich läuft auseinander (Browser haben verschiedene Texte) | Text geht verloren, Vertrauen weg | Server transformiert nie, die Logik kommt aus `@codemirror/state`. Konvergenztest, Testfälle für `TextChanges` aus CodeMirror, `opened` liefert bei jedem Neuladen den Stand des Servers. |
| Umbau von Undo und `setText` in der Oberfläche größer als gedacht | S9 dauert länger | zuerst nur der Markdown-Editor live, visuelle Editoren solange mit Hinweis „wird gerade von Ana bearbeitet“ |
| Rechtefehler macht Vertrauliches sichtbar | Vertrauen weg, Kunde weg | eine Stelle (`AccessResolver`), 404-Regel, Architekturtest, Rechte-Matrix, Sicherheitsprüfung vor 1.0 |
| Kunde hat kein PostgreSQL oder darf keine Erweiterung anlegen | Installation hakt | mitgelieferte Compose-Datei, Anleitung „Erweiterung `pg_trgm` vorab anlegen“, Start-Check mit klarer Meldung |
| Outbox staut sich (Index hinterher) | Suche zeigt alten Stand | Metriken `outbox_pending` und `outbox_lag_seconds`, Index-Arbeit je Pfad klein halten. Last messen in S8. |
| Oberfläche und Server laufen auseinander | Fehler erst beim Kunden | Ende-zu-Ende-Tests, Oberfläche im selben Image, gemeinsame Versionsnummer |
| Zu viel auf einmal (eine Person, nebenberuflich) | nichts wird fertig | strikte Schrittfolge, M8 und M9 erst nach Design-Partner-Feedback |
| IdPs liefern Gruppen unterschiedlich (IDs, Overage bei Entra ID) | Rechte stimmen nicht | `GroupNameMap`, SCIM als sauberer Weg, Anleitung je IdP |
| .NET 11 läuft während der Beta aus | Kunden fragen nach Support | Upgrade auf .NET 12 LTS fest eingeplant (Dez 2027) |

## Offene Entscheidungen

| Frage | Vorschlag | Bis |
|---|---|---|
| Ein Repo für Oberfläche und Server oder zwei? | ein Repo, Ordner `app/` und `server/`, gemeinsame Version | S1 |
| Lizenz des Server-Codes | geschlossen (siehe Roadmap), Kern Apache 2.0 | S1 |
| Kommentare im Server statt erst in der Cloud? | nein, Rolle ist vorbereitet. Mit der Live-Bearbeitung sind sie aber leichter: Anker lassen sich mit den Schritten verschieben. | nach E4 |
| SSE in die WebSocket-Verbindung legen (eine Verbindung je Tab) | erst wenn zwei Verbindungen je Tab stören | nach 1.0 |
| Schreibgeschützter Git-Spiegel für Server-Spaces (`git clone` aus dem Server) | erst, wenn Kunden danach fragen; erzeugt aus den Änderungssätzen wie der Export | nach 1.0 |
| Mehrere Instanzen (Hochverfügbarkeit) | nicht vor 1.0. Vorbereitet: kein Zustand im Container, Outbox mit `NOTIFY`, Advisory Locks. Fehlt: Cache-Invalidierung über `NOTIFY`, Tests mit zwei Instanzen. | nach 1.0 |
| GitLab-Gruppen als Gruppenquelle (Adapter) | nur auf Nachfrage | nach 1.0 |
