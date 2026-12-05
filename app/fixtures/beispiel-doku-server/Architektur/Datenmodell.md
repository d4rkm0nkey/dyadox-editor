# Datenmodell

**PostgreSQL** (ab Version 16) hält alles: Metadaten, Rechte, **Inhalte mit Versionen**, Index und Suche. Der Server-Container selbst hat keinen Zustand. Wie die Inhalte gespeichert werden, beschreibt [Speicher](Speicher.md).

Vier Teile mit unterschiedlicher Lebensdauer:

| Teil | Quelle der Wahrheit? | Verloren, was dann? |
|---|---|---|
| Identität und Rechte | ja | aus der Sicherung. Gruppen aus Login und SCIM kommen von selbst wieder. |
| Spaces und Veröffentlichungen | ja | aus der Sicherung |
| Inhalte und Versionen | ja (Server-Spaces), Kopie (Repo-Spaces) | aus der Sicherung. Repo-Spaces zur Not neu veröffentlichen. |
| Index, Suche, Backlinks | **nein**, nur abgeleitet | `POST /api/v1/system/reindex` baut alles aus `Files` neu |

## Inhalte

![Inhalte](Datenmodell/inhalte.viz)

Das Modell übernimmt die Idee von Git: **unveränderliche Inhalte, adressiert über ihren Hash**. Es legt sie aber in Tabellen ab, damit Schreiben, Versionen und Index in **einer Transaktion** passieren.

| Tabelle | entspricht in Git | Inhalt |
|---|---|---|
| `Blobs` | Blob | jeder Dateiinhalt genau einmal, auch wenn er in vielen Spaces und Versionen vorkommt |
| `Files` | Arbeitsverzeichnis / HEAD | aktueller Stand: je Space und Pfad ein Blob. Hiervon liest die Oberfläche. `HeadVersion` und `CheckpointVersion` gehören zur Live-Bearbeitung. |
| `DocSteps` | – (wie ungespeicherte Änderungen im Editor, aber geteilt) | Live-Schritte nach dem letzten Checkpoint, siehe [Live-Bearbeitung](Live-Bearbeitung.md) |
| `FileRevisions` | Änderung einer Datei in einem Commit | jede Änderung eines Pfads, `BlobHash = null` heißt gelöscht |
| `ChangeSets` | Commit | Änderungen, die zusammengehören: eine Veröffentlichung oder eine Bearbeitungssitzung im Space, mit allen Autoren |
| `OutboxEvents` | – | Ereignisse für Index und SSE, im selben Commit geschrieben (Outbox-Muster) |

## Identität

![Identität](Datenmodell/identitaet.viz)

- Eine Person ist eindeutig über `(Issuer, Subject)` aus dem OIDC-Token, **nicht** über die E-Mail.
- Gruppen aus dem Login (`Source = Login`) werden bei jeder Anmeldung abgeglichen. Gruppen aus SCIM und API bleiben davon unberührt.
- Tokens werden nie im Klartext gespeichert. Das Präfix (`sda_7Hk2…`) zeigt die Oberfläche, damit man Tokens wiedererkennt.

## Spaces, Rechte, Veröffentlichungen

![Spaces](Datenmodell/spaces.viz)

- `Slug` ist **firmenweit eindeutig** und ändert sich beim Umhängen nicht. Links zwischen Spaces (`space:retoure-api/Gutschrift.md`) bleiben so gültig.
- `PrincipalType` ist `User`, `Group` oder `Everyone`. `Everyone` braucht man selten, weil `Visibility = Internal` dasselbe für Leserechte leistet.
- Vorschau-Spaces (`Kind = Preview`) und Entwürfe (`Kind = Draft`) zeigen mit `BaseSpaceId` auf ihren Space und haben dessen Rechte. Sie erscheinen nicht im Baum.
- Die Systemspalte `xmin` dient als Concurrency-Token (`UseXminAsConcurrencyToken`), damit zwei Admins einen Space nicht gleichzeitig umhängen.

## Index, Audit, Lizenz, Plattform

![Index](Datenmodell/index.viz)

`DataProtectionKeys` hält die Schlüssel für Cookies und verschlüsselte Plattform-Tokens (`PersistKeysToDbContext`). Damit braucht der Container kein Volume.

## Indizes und Eindeutigkeit

| Tabelle | Index | Zweck |
|---|---|---|
| `Users` | eindeutig `(Issuer, Subject)` | Anmeldung |
| `Users` | eindeutig `ScimExternalId` (wenn gesetzt) | SCIM |
| `Groups` | eindeutig `Name` | Gruppen aus Claims per Name zuordnen |
| `GroupMembers` | Schlüssel `(GroupId, UserId, Source)`, Index `UserId` | Gruppen einer Person |
| `Spaces` | eindeutig `Slug`, Index `ParentId`, Index `BaseSpaceId` | Baum, Vorschauen |
| `RoleAssignments` | eindeutig `(SpaceId, PrincipalType, PrincipalId, Source)` | eine Rolle je Quelle |
| `PublishTokens`, `ApiTokens` | eindeutig `Hash` | Token in O(1) finden |
| `Publications` | Index `(SpaceId, ReceivedAt desc)`, eindeutig `(SpaceId, SourceCommit, SourceBranch)` | Verlauf, doppelte Uploads erkennen |
| `Blobs` | Schlüssel `Hash` | Deduplizierung |
| `Files` | Schlüssel `Id`, eindeutig `(SpaceId, Path)`, Index `BlobHash`, Index `Id WHERE HeadVersion > CheckpointVersion` | Lesen, Vergleich, Aufräumen der Blobs, offene Checkpoints nach dem Start |
| `DocSteps` | Schlüssel `(FileId, Version)`, Index `At` | Schritte nachholen, Aufräumen nach 24 h |
| `FileRevisions` | Index `(SpaceId, Path, At desc)`, Index `ChangeSetId`, Index `BlobHash` | Verlauf einer Seite, Änderungssatz |
| `ChangeSets` | Index `(SpaceId, OpenedAt desc)`, eindeutig `(SpaceId) WHERE ClosedAt IS NULL AND Kind = 'Edit'` | Verlauf, offene Sitzung des Space finden |
| `OutboxEvents` | Index `Id WHERE ProcessedAt IS NULL` | Worker holt Offenes |
| `Pages` | Schlüssel `(SpaceId, Path)`, **GIN** auf `Search`, **GIN `gin_trgm_ops`** auf `Title` | Volltext, Tippfehler und Vorschläge beim Tippen |
| `Links` | Index `(TargetSpaceId, TargetPath)`, Index `(SourceSpaceId, SourcePath)` | Backlinks, beim Löschen aufräumen |
| `AuditEntries` | Index `At desc`, Index `(TargetType, TargetId)` | Audit-Abfragen |

## PostgreSQL einrichten

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;        -- in einer Migration, braucht Rechte zum Anlegen

-- Suchspalte: generiert, gewichtet, deutsch gestemmt („Gutschriften“ findet „Gutschrift“)
ALTER TABLE "Pages" ADD COLUMN "Search" tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('german', coalesce("Title", '')),    'A') ||
    setweight(to_tsvector('german', coalesce("Headings", '')), 'B') ||
    setweight(to_tsvector('german', coalesce("Body", '')),     'D')
) STORED;
CREATE INDEX "IX_Pages_Search" ON "Pages" USING gin ("Search");
CREATE INDEX "IX_Pages_Title_trgm" ON "Pages" USING gin ("Title" gin_trgm_ops);
```

- EF Core mit `Npgsql.EntityFrameworkCore.PostgreSQL`. Die generierte Spalte und die GIN-Indizes kann Npgsql abbilden (`HasGeneratedTsVectorColumn`, `HasMethod("gin")`). Wo nicht, `migrationBuilder.Sql(...)`.
- Zeiten als `timestamptz`, IDs als `uuid` (`Guid.CreateVersion7()`), Hashes als `bytea` (32 Byte).
- Die Sprache der Suche (`german`) ist eine Einstellung (`Search:Language`). Für englische Doku `english` oder `simple`. Ein Wechsel braucht einen Reindex.
- Verbindungen über den eingebauten Pool von Npgsql. Lange Arbeiten (Entpacken, Parsen) passieren **vor** der Transaktion, Transaktionen bleiben kurz.
