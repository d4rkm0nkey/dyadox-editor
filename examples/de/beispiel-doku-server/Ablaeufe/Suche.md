# Suche

Volltextsuche über alles, was die Person sehen darf. Die Rechte filtern **in der SQL-Abfrage**, nicht danach. So kann eine Seite nie über Trefferzahl, Ausschnitt oder Reihenfolge durchsickern.

![Suche](Suche/ablauf.viz)

## Abfrage

```sql
WITH q AS (SELECT websearch_to_tsquery('german', @query) AS tsq)
SELECT p."SpaceId", p."Path", p."Title",
       ts_headline('german', p."Body", q.tsq,
                   'StartSel=<mark>, StopSel=</mark>, MaxFragments=2, MaxWords=18') AS snippet,
       ts_rank_cd(p."Search", q.tsq)                                              AS rank
FROM   "Pages" p, q
WHERE  p."Search" @@ q.tsq
  AND  p."SpaceId" = ANY(@visibleSpaces)          -- uuid[]
ORDER  BY rank DESC
LIMIT  @take;
```

- `@visibleSpaces` ist ein `uuid[]`-Parameter. Das geht auch bei tausenden Spaces in einer Abfrage.
- `websearch_to_tsquery` nimmt die Eingabe der Person direkt und sicher an: Wörter, `"genaue Phrase"`, `-ausschließen`, `or`. Ein eigener Übersetzer ist nicht nötig.
- Das deutsche Stemming findet „Gutschriften“ bei „Gutschrift“ und „veröffentlicht“ bei „veröffentlichen“.
- `ts_headline` ist teuer. Es läuft erst auf den `LIMIT` Treffern (Unterabfrage mit Rang zuerst, Ausschnitt danach), sobald die Messung das nötig macht.
- **Vorschläge beim Tippen** (Titel): `"Title" % @prefix OR "Title" ILIKE @prefix || '%'` über den `pg_trgm`-Index, sortiert nach `similarity`. Das findet auch Tippfehler wie „Gutschirft“.
- Vorschau- und Entwurfs-Spaces sind nicht in `@visibleSpaces`, sie sollen keine Treffer doppeln.
- `space=` in der Anfrage grenzt auf einen Space und seine Unter-Spaces ein (Schnittmenge mit den sichtbaren).

## Indizieren

![Indexieren](Suche/indexieren.viz)

| Spalte in `Pages` | Inhalt | Gewicht in `Search` |
|---|---|---|
| `Title` | erste `#`-Überschrift, sonst Dateiname ohne Endung | A |
| `Headings` | alle weiteren Überschriften | B |
| `Body` | Fließtext, Tabellen, Kurzschreibweise in Komponenten (`LoanService -> Pulsar: …`), Attribute wie `title="…"` und `label="…"` | D |

Die Spalte `Search` erzeugt PostgreSQL selbst (generierte Spalte, siehe [Datenmodell](../Architektur/Datenmodell.md#postgresql-einrichten)). Der Index schreibt nur die drei Textspalten.

Die Kurzschreibweise der Diagramme ist absichtlich Text. Darum findet die Suche auch Namen, die nur in einem Diagramm stehen. Für den Server reicht es, Inhalte von Komponenten-Tags als Text zu nehmen. Er muss die Diagramme nicht verstehen.

## Links und Backlinks

| Schreibweise | Auflösung |
|---|---|
| `[Text](Gutschrift.md)` | relativ zur Seite, im selben Space |
| `![Titel](Retoure/kontext.viz)` | relativ, Art `Embed` |
| `[Text](space:retoure-api/Gutschrift.md)` | anderer Space per Slug |
| `[Text](https://…)` | extern, wird nicht gespeichert |

- `IsBroken = true`, wenn das Ziel fehlt. Die Oberfläche zeigt kaputte Links im Space an, **aber nur Links in sichtbare Ziele**. Ein Link in einen unsichtbaren Space ist für die Person einfach ein Link, der nicht aufgeht (404).
- Wird eine Seite gelöscht oder umbenannt, setzt der Index alle Links auf sie auf `IsBroken`. Kommt sie wieder, werden sie wieder gültig. Dafür sucht der Index über `(TargetSpaceId, TargetPath)`.
