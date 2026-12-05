# Live-Bearbeitung

Mehrere Personen bearbeiten dieselbe Seite gleichzeitig, wie in Confluence oder Google Docs. Jede sieht die Änderungen der anderen nach Bruchteilen einer Sekunde, dazu deren Cursor. Das gilt für Textdateien in Server-Spaces und Entwürfen (`.md`, `.viz`, `.json`, `.yaml`, `.css`). Rohdateien wie Bilder werden weiter als Ganzes ersetzt (siehe [Speicher](Speicher.md#schreiben-in-einem-server-space)).

## Prinzip: Der Server legt die Reihenfolge fest

Das Verfahren stammt aus `@codemirror/collab` (Operational Transformation mit zentraler Instanz). Die Oberfläche nutzt CodeMirror 6 schon.

1. Jede Textdatei hat eine **Version**, einen Zähler. Jede Änderung ist ein **Schritt**: ein `ChangeSet` von CodeMirror als JSON.
2. Der Browser schickt seine noch nicht bestätigten Schritte zusammen mit der Version, auf der sie beruhen.
3. Passt die Version zum Stand im Server, nimmt der Server die Schritte an, vergibt die nächsten Versionsnummern und verteilt sie an alle Browser, die die Datei offen haben, auch an den Absender.
4. Passt sie nicht, weil jemand schneller war, lehnt der Server ab. Der Browser bekommt die fremden Schritte ohnehin, verschiebt seine eigenen darüber (`rebase`) und schickt sie erneut.

**Der Server transformiert nie.** Er vergleicht nur Versionen, wendet Schritte auf Text an und speichert. Die schwierige Logik, also Schritte übereinander verschieben, steckt im Browser in `@codemirror/state`. Sie ist erprobt und wird nicht nachgebaut. Der Teil im Server sind in C# einige hundert Zeilen.

![Ablauf](Live-Bearbeitung/ablauf.viz)

## Warum dieses Verfahren

| Ansatz | Bewertung |
|---|---|
| ETag und 409 (erster Entwurf) | einfach, aber zwei Personen in derselben Seite stören sich. Die zweite muss entscheiden, wessen Fassung gilt. Für Fachbereiche, die gemeinsam an einem Prozess schreiben, reicht das nicht. |
| Sperre „wird bearbeitet“ | blockiert andere, Sperren bleiben nach geschlossenem Tab hängen |
| CRDT mit Yjs | stark offline und ohne zentrale Reihenfolge. In .NET aber nur über `YDotNet` (native Rust-Bibliothek `yrs` per FFI) oder einen zweiten Dienst in Node (Hocuspocus). Ohne eines davon sähe der Server nur binäre Updates und nicht den Text, den Suche, Versionen und Export brauchen. Dokumente wachsen durch Grabsteine. |
| **Zentrale Reihenfolge (gewählt)** | Der Server hat ohnehin das letzte Wort (Rechte, Versionen). Reines .NET, Text bleibt Text, Schritte sind lesbares JSON. Nachteil: Ohne Verbindung gibt es keine Bestätigung. Für einen Server im Firmennetz ist das kein Problem, kurze Unterbrechungen holt der Browser nach. |

Für SuperDoc Cloud bleibt Yjs die Planung, weil dort Offline und Mobil-Apps zählen. Beide Wege bearbeiten nur den Markdown-Text, deshalb passt das zusammen.

## Bausteine

| Baustein | Wo | Aufgabe |
|---|---|---|
| `DocSteps` | PostgreSQL | Schritte, Schlüssel `(FileId, Version)` |
| `Files.HeadVersion` | PostgreSQL | neueste Version. `UPDATE … WHERE HeadVersion = @v` ist die ganze Logik für die Reihenfolge. |
| `Files.BlobHash`, `Files.CheckpointVersion` | PostgreSQL | ganzer Text als Blob, gültig für diese Version |
| `LiveEndpoint`, `LiveHub` | Modul Content | WebSocket-Verbindungen, Abos je Datei, Anwesenheit, `LISTEN superdoc_live` |
| `LiveDocCache` | Modul Content, im Speicher | aktueller Text und Version je offener Datei. Prüfen und Lesen müssen so keine Schritte nachrechnen. Ein Cache, keine Quelle. |
| `TextChanges` | Modul Content | Schritt auf Text anwenden, Schritt aus zwei Texten berechnen |
| `CheckpointWorker` | Modul Content, Hintergrund | schreibt nach einer Pause den Text als Blob und die Revision |
| Live-Client | Oberfläche, `store.ts` | ein `EditorState` ohne Ansicht mit `collab()` je offener Datei |

Tabellen: [Datenmodell → Inhalte](Datenmodell.md#inhalte).

## Schritte annehmen

```sql
BEGIN;
-- 1. Reihenfolge: Nur wer auf dem neuesten Stand aufsetzt, kommt durch.
UPDATE "Files" SET "HeadVersion" = @v + @n, "UpdatedAt" = now(), "UpdatedBy" = @user
WHERE "Id" = @file AND "HeadVersion" = @v;
-- 0 Zeilen → ROLLBACK, Antwort "behind". Kein Fehler, sondern der Normalfall bei gleichzeitigem Tippen.

-- 2. Schritte speichern
INSERT INTO "DocSteps" ("FileId", "Version", "ClientId", "UserId", "Changes", "At")
SELECT @file, @v + s.ord, @client, @user, s.changes, now()
FROM unnest(@changes::jsonb[]) WITH ORDINALITY AS s(changes, ord);

-- 3. alle Instanzen wecken. NOTIFY geht erst beim COMMIT raus.
SELECT pg_notify('superdoc_live', @file::text || ':' || (@v + @n));
COMMIT;
```

- Das `UPDATE` sperrt die Zeile der Datei bis zum Commit. Schritte für dieselbe Datei laufen so nacheinander, andere Dateien parallel. Es ist dasselbe Muster wie beim ETag im [Speicher](Speicher.md#schreiben-in-einem-server-space).
- **Vor der Transaktion** prüft der Server mit dem `LiveDocCache`: Die Rolle ist mindestens Bearbeiten, die Lizenz erlaubt Schreiben, jeder Schritt passt zur Länge des Textes, und der Text wird nicht größer als `Content:MaxFileBytes`. Ein ungültiger Schritt ergibt eine `error`-Nachricht, die Verbindung bleibt offen.
- **Verteilt wird immer über `NOTIFY`**, auch innerhalb derselben Instanz. Der `LiveHub` liest neue Schritte (`WHERE "FileId" = @f AND "Version" > @bekannt`) und schickt sie an alle Abos der Datei. So verhält sich der Server mit einer oder mehreren Instanzen gleich.
- Ein Browser hat höchstens einen `push` gleichzeitig offen. Wer schnell tippt, schickt deshalb mehrere Schritte in einem `push`.

## Schritte im Server anwenden

CodeMirror beschreibt eine Änderung (`ChangeSet.toJSON()`) als Liste. Eine Zahl heißt „so viele Zeichen unverändert übernehmen“. Ein Array `[gelöscht, …eingefügte Zeilen]` heißt „so viele Zeichen löschen, dann diese Zeilen einfügen“.

```json
[12, [0, "neues Wort "], 340, [5], 18]
```

Das bedeutet: 12 Zeichen übernehmen, „neues Wort “ einfügen, 340 übernehmen, 5 löschen, 18 übernehmen. Der alte Text hatte also 375 Zeichen. Längen zählen in UTF-16-Einheiten, genau wie `string` in .NET. Positionen passen ohne Umrechnung.

```csharp
public static class TextChanges
{
    /// Wendet ein ChangeSet von CodeMirror (toJSON) auf den Text an.
    public static string Apply(string doc, JsonElement changes)
    {
        if (changes.ValueKind != JsonValueKind.Array) throw new InvalidStepException();
        var sb = new StringBuilder(doc.Length + 64);
        var pos = 0;
        foreach (var part in changes.EnumerateArray())
        {
            if (part.ValueKind == JsonValueKind.Number)                    // unverändert übernehmen
            {
                var len = part.GetInt32();
                if (len < 0 || pos + len > doc.Length) throw new InvalidStepException();
                sb.Append(doc, pos, len);
                pos += len;
                continue;
            }
            if (part.ValueKind != JsonValueKind.Array || part.GetArrayLength() == 0)
                throw new InvalidStepException();
            var del = part[0].GetInt32();                                   // löschen …
            if (del < 0 || pos + del > doc.Length) throw new InvalidStepException();
            pos += del;
            for (var i = 1; i < part.GetArrayLength(); i++)                 // … und Zeilen einfügen
            {
                if (i > 1) sb.Append('\n');
                sb.Append(part[i].GetString() ?? throw new InvalidStepException());
            }
        }
        if (pos != doc.Length) throw new InvalidStepException();            // Schritt passt nicht zum Text
        return sb.ToString();
    }

    /// Schritt aus altem und neuem Text, für PUT. Zeilenweiser Myers-Diff, damit nur
    /// geänderte Zeilen ersetzt werden und gleichzeitige Live-Änderungen an ihrer Stelle bleiben.
    public static JsonArray Diff(string oldText, string newText) => …;
}
```

- **Zeilenenden:** CodeMirror zählt jeden Zeilenumbruch als ein Zeichen. Live-Texte haben deshalb immer `\n`. Hat eine Datei `\r\n`, schreibt der Server sie beim ersten Öffnen normalisiert als neuen Checkpoint.
- **Tests:** Ein kleines Node-Skript erzeugt mit `@codemirror/state` zufällige Änderungen und legt Text vorher, `toJSON()` und Text nachher als Testdateien ab. Der C#-Test prüft, dass `Apply` für alle Fälle dasselbe Ergebnis liefert. So bleibt das Format an CodeMirror gebunden, auch wenn sich die Bibliothek ändert.

## Vom Schritt zur Version (Checkpoint)

Schritte sind sehr klein, oft nur ein paar Zeichen. Lesen ohne Live-Verbindung, Suche, Verlauf und Export brauchen ganze Texte. Der `CheckpointWorker` macht daraus Blobs und Revisionen.

![Checkpoint](Live-Bearbeitung/checkpoint.viz)

| Regel | Wert | Konfiguration |
|---|---|---|
| Checkpoint nach einer Pause | 3 s ohne neuen Schritt in der Datei | `Live:CheckpointIdle` |
| spätestens | alle 30 s, solange getippt wird | `Live:CheckpointMax` |
| sofort | wenn die letzte Person die Datei schließt, vor Umbenennen, Löschen, Export und dem Einreichen eines Entwurfs | – |
| nach einem Absturz | beim Start für alle Dateien mit `HeadVersion > CheckpointVersion` | – |

In einer Transaktion passiert dann:

1. Text = Blob des letzten Checkpoints plus alle Schritte danach, meist direkt aus dem `LiveDocCache`.
2. `INSERT INTO "Blobs" … ON CONFLICT DO NOTHING`.
3. `UPDATE "Files" SET "BlobHash" = @h, "CheckpointVersion" = @head WHERE "Id" = @file AND "CheckpointVersion" < @head`.
4. Revision im offenen Änderungssatz des Space ersetzen oder anlegen, Autoren der Schritte zu `Authors` hinzufügen (siehe [Speicher → Versionen](Speicher.md#versionen)).
5. `ContentChanged` in die Outbox, damit Index, Backlinks, SSE und Lizenzzählung folgen.

Ein `pg_try_advisory_xact_lock` je Datei verhindert, dass zwei Instanzen denselben Checkpoint schreiben.

**Lesen ist immer aktuell.** `GET /file` liefert den Checkpoint plus alle Schritte danach. Nur Suche, Backlinks und Verlauf können bis zu 30 Sekunden hinterherhängen.

**Aufräumen:** Schritte bis zum Checkpoint bleiben 24 Stunden liegen (`Live:StepRetention`). So kann ein Browser nach einer Unterbrechung nachholen. Danach löscht sie der `BlobCleanupJob`. Für den Verlauf werden sie nicht gebraucht, er besteht aus Revisionen.

## Protokoll

Eine WebSocket-Verbindung je Browser-Tab: `GET /api/live` ([Endpunkt 20](../Schnittstellen/Oberflaeche-API.md#suche-ereignisse-und-live-bearbeitung)). Nachrichten sind JSON in Text-Frames, jede mit dem Feld `t` für den Typ.

**Browser → Server**

| `t` | Felder | Bedeutung |
|---|---|---|
| `open` | `space`, `path`, `since?` | Datei abonnieren. Ohne `since` kommt der ganze Text, mit `since` kommen die Schritte nach dieser Version (Wiederverbinden). |
| `push` | `file`, `version`, `steps: [changes]` | eigene Schritte, die auf `version` beruhen |
| `cursor` | `file`, `ranges: [{ anchor, head }]` | eigene Auswahl. Der Browser schickt höchstens 5 je Sekunde. |
| `close` | `file` | Abo beenden |

**Server → Browser**

| `t` | Felder | Bedeutung |
|---|---|---|
| `hello` | `clientId` | gleich nach dem Verbinden. Daran erkennt der Browser seine eigenen Schritte. |
| `opened` | `file`, `version`, `text?`, `canEdit` | Startstand, oder bei `since` nur die Version |
| `steps` | `file`, `from`, `steps: [{ changes, clientId, user }]` | neue Schritte, der erste hat die Version `from`. Die eigenen sind dabei. |
| `behind` | `file`, `version` | `push` abgelehnt, weil jemand schneller war. Die fehlenden Schritte kommen als `steps`. |
| `presence` | `file`, `people: [{ user, name, color, ranges }]` | wer die Datei offen hat, mit Cursor |
| `moved` | `file`, `path` | Datei wurde umbenannt. Das Abo bleibt, weil `FileId` gleich bleibt. |
| `closed` | `file`, `reason` | `deleted`, `access`, `too-far-behind` |
| `error` | `code`, `file?` | z. B. `invalid-step`, `too-large`, `license`, `not-found` |

```text
← {"t":"hello","clientId":"k3x9"}
→ {"t":"open","space":"retoure","path":"Ablauf.md"}
← {"t":"opened","file":"0193b0c4-…","version":41,"text":"# Ablauf\n…","canEdit":true}
→ {"t":"push","file":"0193b0c4-…","version":41,"steps":[[9,[0,"Retouren"],120]]}
← {"t":"steps","file":"0193b0c4-…","from":42,"steps":[{"changes":[9,[0,"Retouren"],120],"clientId":"k3x9","user":"ana"}]}
```

Regeln:

- **Anmeldung** per Cookie beim Upgrade, wie bei REST. Zusätzlich prüft der Server den Kopf `Origin` gegen `PublicUrl` und antwortet sonst mit 403. Browser schicken Cookies auch dann mit, wenn eine fremde Seite die WebSocket-Verbindung öffnet (Cross-Site WebSocket Hijacking). SameSite und der CSRF-Kopf schützen hier nicht.
- **Rechte:** `open` braucht Lesen, `push` braucht Bearbeiten. Wer nur lesen darf, sieht Änderungen trotzdem live mit. Ändert sich `AccessVersion`, prüft der Hub alle Abos neu und schickt bei Bedarf `closed` mit `access`. Fehlt das Leserecht, antwortet `open` mit `error` `not-found`, wie die 404-Regel bei REST.
- **Lebenszeichen:** WebSocket-Ping alle 25 s (`KeepAliveInterval`), damit Proxys die Verbindung nicht schließen.
- **Grenzen:** höchstens 20 Dateien je Verbindung, 50 Personen je Datei, 1 MB je `push`.
- **Wiederverbinden:** Der Browser schickt `open` mit `since` = letzte bestätigte Version und danach seine unbestätigten Schritte. Sind die nötigen Schritte schon aufgeräumt (über 24 Stunden), kommt `closed` mit `too-far-behind`. Die Oberfläche lädt dann neu und bietet die eigenen nicht gesendeten Änderungen als Diff zum Übernehmen an.

## Im Browser

- Je offener Datei hält `store.ts` einen `EditorState` ohne Ansicht mit `collab({ startVersion, clientID })` aus `@codemirror/collab` (neue Abhängigkeit). Alle Editoren ändern Text schon heute nur über `setText` und `replaceRange`. Diese beiden Funktionen werden zu Transaktionen auf diesem Zustand.
- **`setText` braucht einen feineren Diff.** Heute macht es aus Präfix und Suffix **einen** Bereich. Ändert ein visueller Editor zwei weit auseinanderliegende Stellen, würde der Schritt alles dazwischen ersetzen, und eine gleichzeitige fremde Änderung dort landete an der falschen Stelle. Deshalb vergleicht `setText` künftig zeilenweise (Myers-Diff) und erzeugt mehrere kleine Bereiche.
- `sendableUpdates(state)` liefert, was zu schicken ist. Eingehende `steps` gehen durch `receiveUpdates(state, updates)`. Das bestätigt die eigenen und verschiebt die fremden. Danach ruft der Store `notify(path)` wie heute auf, Vorschau und visuelle Editoren zeichnen neu.
- **Rückgängig:** Das heutige Undo im Store merkt sich ganze Texte und würde fremde Änderungen mit zurücknehmen. Es wird auf `history()` aus `@codemirror/commands` am Zustand ohne Ansicht umgestellt. Das nimmt nur eigene Änderungen zurück und verschiebt sie über fremde. Das ist der größte Umbau in der Oberfläche.
- **Speichern entfällt.** Aus dem Editor gibt es kein `PUT` mehr, jeder bestätigte Schritt ist gespeichert. Die Anzeige „gespeichert“ bedeutet „keine unbestätigten Schritte“, „nicht verbunden“ zeigt sie bei Abbruch.
- **Andere Personen:** Im Markdown-Editor zeigt eine CodeMirror-Erweiterung fremde Cursor und Auswahlen mit Namen. Visuelle Editoren zeigen oben, wer die Datei gerade offen hat.

## Visuelle Editoren und layout.json

- Graph-, Board- und Zeitachsen-Editoren schreiben minimale Textänderungen. Ändern zwei Personen verschiedene Knoten, ändern sie verschiedene Zeilen. Das geht ohne Weiteres zusammen.
- Ändern beide denselben Knoten, gilt die spätere Änderung, wie im Text.
- `layout.json` schreibt die Oberfläche mit `JSON.stringify(…, null, 2)`, also jeden Wert auf eine eigene Zeile. Gleichzeitiges Verschieben verschiedener Knoten trifft verschiedene Zeilen.
- Ist das JSON nach dem Zusammenführen doch ungültig (z. B. ein Knoten gelöscht, während ein anderer ihn verschiebt), repariert **nur der Browser, dessen Schritt es ungültig gemacht hat**: letzter gültiger Stand plus eigene Positionen, neu geschrieben als weiterer Schritt. Weil genau ein Browser zuständig ist, reparieren nicht alle gleichzeitig.
- Diagramm-Texte dürfen zwischendurch ungültig sein, wie beim Tippen allein. Die Vorschau zeigt dann den Fehler wie heute.

## Fälle

| Fall | Verhalten |
|---|---|
| zwei Personen tippen im selben Absatz | beide Änderungen bleiben, die Reihenfolge legt der Server fest |
| Netz zwei Minuten weg | weiter tippen, Hinweis „nicht verbunden“, beim Wiederverbinden nachholen und senden |
| Netz über 24 Stunden weg, oder Server aus einer Sicherung zurückgespielt | `too-far-behind`, eigene Änderungen als Diff anbieten |
| Seite wird gelöscht, während andere tippen | `closed` mit `deleted`, der Text bleibt zum Kopieren stehen |
| Seite wird umbenannt | `moved`, die Oberfläche folgt, nichts geht verloren |
| Server startet neu | Schritte liegen in der Datenbank, den Checkpoint holt der Worker nach, Browser verbinden neu mit `since` |
| Skript schreibt per `PUT` mit passendem ETag | wird ein Schritt mit `clientId = "api"`, Live-Browser sehen ihn sofort |
| alte Version wiederherstellen | Die Oberfläche schickt den Unterschied zum aktuellen Text als Schritt. Alle sehen es sofort, Rückgängig geht. |
| Lizenz abgelaufen | `push` → `error` `license`. Lesen und Mitlesen gehen weiter. |

## Last

Ein `push` ist eine kurze Transaktion (1–3 ms). Weil je Browser nur ein `push` unterwegs ist, kommen auch bei schnellem Tippen höchstens etwa 10 je Sekunde und Person. 50 Personen, die gleichzeitig tippen, erzeugen also unter 500 kleine Transaktionen je Sekunde, für PostgreSQL wenig. Ein Schritt ist meist unter 100 Byte und wird nach 24 Stunden gelöscht.
