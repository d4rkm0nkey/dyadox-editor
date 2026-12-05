# Speicher

Alle Inhalte liegen in **PostgreSQL**. Das Modell folgt der Idee von Git (unveränderliche Inhalte, adressiert über ihren Hash), aber in Tabellen. So passieren Schreiben, Versionieren, Index-Auftrag und Ereignis in **einer Transaktion**. Es gibt keinen Zustand neben der Datenbank, keine Ordner auf einem Volume und keine Git-Bibliothek. Git ist nur noch **Exportformat**.

## Warum nicht Ordner und Git

Der erste Entwurf hatte drei Speicher: Ordner mit dem aktuellen Stand, ein Git-Repo je Space und eine Datenbank für den Index. Die Gründe für den Wechsel:

| Problem mit Ordnern + Git | Mit Inhalten in PostgreSQL |
|---|---|
| keine gemeinsame Transaktion: Datei geschrieben, Commit fehlt, Index veraltet | eine Transaktion für alles |
| Veröffentlichen braucht Ordner-Tausch und Zurückrollen | eine Transaktion, MVCC zeigt alt oder neu |
| Auto-Commit-Worker, weil Git bewusste Commits will, der Editor aber laufend ändert | Änderungssätze je Space, gebildet beim Checkpoint |
| Sicherung braucht eine globale Sperre, damit Dateien und DB zusammenpassen | `pg_dump` oder die PostgreSQL-Sicherung des Kunden |
| Volume im Container, schwierig auf Netzwerkspeicher | Container ohne Zustand, mehrere Instanzen später möglich |
| LibGit2Sharp mit nativer Bibliothek | keine |

**Was verloren geht:** Ein Server-Space lässt sich nicht live mit `git clone` holen. Wer mit Git arbeiten will, nimmt einen Repo-Space. Ein schreibgeschützter Git-Spiegel für Server-Spaces kann später dazukommen (siehe [Umsetzung](../Umsetzung.md#offene-entscheidungen)).

## Begriffe

| Begriff | Tabelle | Bedeutung |
|---|---|---|
| Blob | `Blobs` | ein Dateiinhalt, Schlüssel = SHA-256. Kommt derselbe Inhalt hundertmal vor, liegt er einmal da. |
| Datei | `Files` | aktueller Stand: `(SpaceId, Path) → BlobHash`, dazu eine feste `Id`, die beim Umbenennen bleibt, und die Versionen für die Live-Bearbeitung. Lesen geht nur hierauf. |
| Schritt | `DocSteps` | eine kleine Live-Änderung an einer Textdatei, siehe [Live-Bearbeitung](Live-Bearbeitung.md) |
| Revision | `FileRevisions` | eine Änderung eines Pfads: neuer Blob, gelöscht (`null`) oder umbenannt (`PreviousPath`) |
| Änderungssatz | `ChangeSets` | was zusammengehört, wie ein Commit: eine Veröffentlichung oder eine Bearbeitungssitzung im Space, auch mit mehreren Autoren |
| Outbox | `OutboxEvents` | Ereignisse, die nach dem Commit verarbeitet werden: Index, SSE, Lizenzzählung |

## Pfade prüfen

`SpacePath` ist ein Werttyp, der nur gültige Pfade enthalten kann (Port von `normalizePath` aus dem POC). Auch ohne Dateisystem bleibt das nötig: Pfade landen in Links, im Export und im MR.

| Regel | Beispiel | Ergebnis |
|---|---|---|
| `\` wird `/`, leere und `.`-Teile fallen weg | `Architektur\\.\container.viz` | `Architektur/container.viz` |
| `..` ist verboten | `../../etc/passwd` | 400 `invalid-path` |
| führendes `/` | `/x` | `x` |
| Laufwerke, `:` | `C:/x` | 400 |
| Steuerzeichen, `\0` | | 400 |
| versteckte Teile (`.git`, `.superdoc`) | `.git/config` | 400 |
| Länge | > 400 Zeichen oder > 32 Ebenen | 400 |
| Unicode | wird nach NFC normalisiert | `Ü` als ein Zeichen, egal woher |

Ordner gibt es nicht als eigene Zeilen. `GET /files` leitet sie aus den Pfaden ab. Leere Ordner (nach `mkdir`) merkt sich der Space als Platzhalter-Datei `Ordner/.keep`, die die Oberfläche nicht zeigt.

## Schreiben in einem Server-Space

Zwei Wege, die bei denselben Zählern in `Files` enden:

| Weg | Wer | Wie |
|---|---|---|
| **Live** | Editor im Browser, für Textdateien | Schritte über WebSocket, siehe [Live-Bearbeitung](Live-Bearbeitung.md) |
| **Ganze Datei** (`PUT`) | Skripte und API, neue Dateien, Rohdateien wie Bilder | mit `If-Match`, wie unten beschrieben |

![Schreiben](Speicher/schreiben.viz)

- **Textdateien per `PUT`:** `If-Match` enthält den ETag des aktuellen Textes. Passt er, berechnet der Server den Unterschied (`TextChanges.Diff`) und nimmt ihn als Schritt an, genau wie einen Live-Schritt mit `clientId = "api"`. Browser, die die Datei offen haben, sehen die Änderung sofort. Passt er nicht, folgt 409 `edit-conflict`.
- **Rohdateien** (Bilder) haben keine Schritte und werden direkt ersetzt:

  ```sql
  UPDATE "Files" SET "BlobHash" = @new, "UpdatedAt" = now(), "UpdatedBy" = @user, "RevisionId" = @rev
  WHERE "SpaceId" = @space AND "Path" = @path AND "BlobHash" = @ifMatch;
  -- 0 Zeilen: Datei geändert oder gelöscht → 409 edit-conflict
  ```

- **Neue Dateien:** `INSERT … ON CONFLICT DO NOTHING` mit `If-None-Match: *`. 0 Zeilen → 409 `exists`. Danach öffnet die Oberfläche die Datei live.
- **If-Match ist Pflicht** für bestehende Dateien, sonst **428**.
- **ETag** = `"sha256-<hex>"` des aktuellen Inhalts. Gibt es Schritte nach dem letzten Checkpoint, berechnet der Server ihn aus dem aktuellen Text im `LiveDocCache`.
- **Konflikte (409)** gibt es nur noch für Skripte und Rohdateien. Im Editor treten sie nicht auf, weil die Live-Bearbeitung gleichzeitige Änderungen zusammenführt.

## Versionen

Live-Schritte sind zu fein für einen Verlauf. Versionen entstehen beim **Checkpoint** (siehe [Live-Bearbeitung](Live-Bearbeitung.md#vom-schritt-zur-version-checkpoint)) und bei jedem `PUT` einer Rohdatei:

1. Der Server sucht den **offenen** Änderungssatz des Space (`Kind = Edit`, `ClosedAt IS NULL`, `LastActivityAt` jünger als 10 Minuten).
2. Gibt es keinen, legt er einen an. Einen abgelaufenen schließt er dabei (`ClosedAt = LastActivityAt`). Dafür braucht es keinen eigenen Job.
3. Hat dieser Änderungssatz schon eine Revision für die Datei, wird sie **ersetzt**. Sonst kommt eine neue dazu.
4. Die Autoren der Schritte kommen in `Authors`, `LastActivityAt = now()`.

Ergebnis: Ana und Cem schreiben 40 Minuten gemeinsam an drei Seiten. Daraus entsteht **ein** Änderungssatz mit drei Revisionen und zwei Autoren. Die Nachricht entsteht automatisch („Bearbeitet: Ablauf, Übersicht“). Beim Export wird die erste Person Autor des Commits, die anderen stehen als `Co-authored-by:` in der Nachricht.

## Veröffentlichen

![Ersetzen](Speicher/ersetzen.viz)

- Das Paket wird **vor** der Transaktion vollständig gelesen und geprüft (siehe [Veröffentlichen](../Schnittstellen/Veroeffentlichen-API.md)). In der Transaktion passiert nur noch Datenbankarbeit.
- `SELECT … FROM "Spaces" WHERE "Id" = @space FOR UPDATE` serialisiert Veröffentlichungen desselben Space. Andere Spaces laufen parallel.
- Nur Unterschiede werden geschrieben. Eine Veröffentlichung mit einer geänderten Seite erzeugt eine Revision, nicht 500.
- Der Änderungssatz trägt `SourceCommit`. So zeigt der Verlauf eines Repo-Space, aus welchem Commit ein Stand stammt.

## Versionen lesen und exportieren

| Was | Wie |
|---|---|
| Verlauf einer Seite | `FileRevisions` nach `(SpaceId, Path)`, neueste zuerst, mit Änderungssatz und Autor |
| Verlauf eines Space | `ChangeSets` nach `SpaceId`, neueste zuerst |
| eine Seite in einer früheren Version | Blob der Revision lesen (`?rev=<revisionId>`) |
| Space zu einem Zeitpunkt | je Pfad die letzte Revision bis dahin (`DISTINCT ON (Path) … ORDER BY Path, At DESC`) |
| Wiederherstellen | Oberfläche liest die alte Version und schickt den Unterschied zum aktuellen Text als Live-Schritt |
| **Export als Git-Repo** | Server schreibt vorher offene Checkpoints und erzeugt dann einen `git fast-import`-Strom: ein Commit je Änderungssatz, mit Autor, Co-Autoren, Zeit und Nachricht. Beim Kunden: `git init && git fast-import < export.fi`. Kein Git im Server nötig. |
| Umstellen auf ein Kunden-Repo | Export, in das Repo pushen, Space als Repo-Space neu verbinden |

## Vorschauen und Entwürfe

| | Vorschau (M8) | Entwurf (M9) |
|---|---|---|
| entsteht durch | `superdoc publish` aus einer MR-Pipeline (`--preview mr-42`) | Person klickt „Bearbeiten“ in einem Repo-Space |
| Slug | `retoure-api~mr-42` | `retoure-api~edit-<kurz-id>` |
| Anlegen | wie Veröffentlichen | `INSERT INTO Files SELECT … FROM Files WHERE SpaceId = @base`. Kopiert nur Zeilen, keine Inhalte. |
| Rechte | wie der Basis-Space | wie der Basis-Space, schreiben nur der Besitzer |
| Lebensende | Pipeline ruft `DELETE /api/v1/previews/mr-42`, sonst nach 14 Tagen | nach Merge/Close des MR oder per Hand |
| Vergleich | `FULL JOIN` der `Files` beider Spaces über `Path`, `BlobHash` vergleichen | ebenso; daraus entstehen die Änderungen für den MR |

## Aufräumen

- **Blobs** ohne Verweis aus `Files` oder `FileRevisions` löscht ein täglicher Job (`BlobCleanupJob`). Es entstehen welche durch gelöschte Vorschauen, Entwürfe und Spaces. Blobs jünger als ein Tag bleiben, damit laufende Transaktionen nicht stören.
- **Outbox**: Erledigte Einträge älter als 7 Tage werden gelöscht.
- **Schritte** (`DocSteps`) bis zum Checkpoint werden nach 24 Stunden gelöscht. Länger braucht sie nur ein Browser, der nachholen will.

## Größen und Grenzen

| Grenze | Wert (Voreinstellung) | Konfiguration |
|---|---|---|
| Datei im Editor | 2 MB | `Content:MaxFileBytes` |
| Rohdatei (Bild) | 10 MB | `Content:MaxRawBytes` |
| Paket beim Veröffentlichen | 50 MB gepackt, 200 MB entpackt | `Publishing:MaxPackageBytes`, `MaxUnpackedBytes` |
| Dateien je Paket | 5.000 | `Publishing:MaxFiles` |
| erlaubte Endungen | `.md .viz .yaml .yml .json .css .svg .png .jpg .jpeg .gif .webp .txt` | `Publishing:AllowedExtensions` |
| Bearbeitungssitzung endet nach | 10 min ohne Änderung im Space | `Content:EditSessionIdle` |
| Checkpoint nach Pause / spätestens | 3 s / 30 s | `Live:CheckpointIdle`, `Live:CheckpointMax` |
| Schritte aufbewahren | 24 h nach dem Checkpoint | `Live:StepRetention` |
| Live: Dateien je Verbindung, Personen je Datei, Größe je `push` | 20, 50, 1 MB | `Live:MaxFilesPerConnection`, `Live:MaxPeoplePerFile`, `Live:MaxPushBytes` |

*Bilder bis 10 MB sind als `bytea` unproblematisch. Werden Rohdateien deutlich größer, kommt eine Blob-Ablage (Dateisystem oder S3) hinter `IBlobStore`. Tabellen und Abläufe bleiben gleich.*
