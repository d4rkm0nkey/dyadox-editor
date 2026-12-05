# Doku mit SuperDoc

Dieser Ordner ist eine SuperDoc-Doku: Markdown mit eingebetteten Diagrammen, die einem gemeinsamen Theme folgen.

<!-- superdoc:begin – erzeugt von `superdoc docs`, nicht von Hand ändern -->

## Regeln

- Jede Seite `X.md` darf einen Ordner `X/` haben. Größere Diagramme liegen dort als `.viz` und werden mit `![Titel](X/name.viz)` eingebettet. Eine `.viz`-Datei hat dieselbe Syntax wie eine Seite.
- Komponenten sind HTML-Tags, ihr Inhalt ist eine Kurzschreibweise (siehe unten). Markdown, Komponenten und eigenes HTML lassen sich mischen.
- Kein Mermaid, PlantUML oder andere Diagramm-Sprachen: die Diagrammtypen unten verwenden. Sie folgen dem Theme und werden geprüft. Vorhandene Mermaid-Blöcke: `superdoc convert <datei> --write`.
- Inhalt statt Darstellung: keine Farben, keine Inline-Styles. Das Aussehen kommt aus Theme und Komponenten. In eigenem CSS nur Theme-Variablen wie `var(--doc-primary)` verwenden.
- Absätze und Listenpunkte stehen in genau einer Zeile, ohne harte Umbrüche. Der Editor bricht am Rand um.
- Gleicher Name im Diagramm = gleiches Element. Soll ein Name mehrfach als eigenes Element vorkommen: `kennung = Name [tags]: Beschreibung` und mit `$kennung` verbinden.
- Code nicht kopieren, sondern einbinden: `<code-file src="../src/X.cs" lines="40-72"></code-file>`.
- Nach jeder Änderung `superdoc check <datei> --json` ausführen und alle Fehler beheben. Fehler nennen Datei, Zeile und oft einen Vorschlag.
- Diagramme mit `superdoc render <datei>` (oder `--block n` für die n-te Darstellung einer Seite) als PNG ansehen und gemeldete Überlappungen und abgeschnittene Texte beheben.
- Neue Diagrammtypen als `components/<name>.plugin.yaml` anlegen (Vorlage: ein vorhandener Typ), danach `superdoc docs` ausführen, damit diese Datei aktuell bleibt.

## Komponenten

### Für alle Diagramme mit Kästen und Pfeilen

- `A -> B` Verbindung
- `A -> B: Text` Verbindung mit Beschriftung
- `Name: Text` Element mit Beschreibung
- `Gruppe: ⏎ A -> B` Gruppe (eingerückt)
- `<part for="Name">…</part>` eigenes HTML im Element
- `kennung = Name [tags]: Text` und `$kennung` derselbe Name als eigenes Element
- Attribute `direction` (tb | lr) und `layout` (layered | tree | radial)

### bars – Balkendiagramm

Werte als Balken oder Säulen, auch gestapelt. Mengen vergleichen (Balken) oder eine Entwicklung über die Zeit zeigen (Säulen).

Attribute: `title`, `form` (balken | säulen), `series`, `scale` (absolut | anteil), `unit`, `height`

- `Montag: 1.234` eine Zeile = ein Balken; Zahlen deutsch geschrieben
- `Montag: 1.234, 56` mehrere Werte = gestapelt
- `series="Automatisch, Manuell"` Namen der Werte (Legende)
- `form="säulen"` senkrechte Säulen, z. B. für Tage
- `scale="anteil"` jede Zeile auf 100 %; rechts steht der Anteil der letzten Reihe

```html
<bars title="Bestellungen" series="Online, Filiale">
  Januar: 1.240, 310
  Februar: 1.105, 290
  März: 1.390, 335
</bars>
```

### board – Board

Übersicht mit frei positionierbaren Elementen. Ein Lagebild oder Dashboard frei zusammenstellen: Elemente per Maus anordnen.

Attribute: `height`

- `<board> ⏎ <kpi id="a" …></kpi> ⏎ </board>` Elemente mit id; Positionen in layout.json
- `height="300"` Mindesthöhe

```html
<board>
  <kpi id="k1" label="Bestellungen heute" value="1.284" trend="+6 %" status="gut"></kpi>
  <card id="c1" title="Hinweis">Inhalt</card>
</board>
```

### c4-container – C4-Container

Container eines Systems – Dienste, Apps, Datenbanken, Topics – und wie sie zusammenhängen. Aus welchen laufenden Teilen besteht das System, welche Technik steckt dahinter und wer spricht mit wem? Die zweite Ebene nach dem Systemkontext.

- `System: ⏎ Dienst: .NET · Aufgabe` Systemgrenze mit Containern; Technik vorn in der Beschreibung
- `Name [person]` Person
- `Name [web]` Web-App
- `Name [db]` Datenbank
- `Name [topic]` Topic
- `Name [job]` Job
- `Name [extern]` Extern
- `Name [ki]` KI-Dienst
- `A --> B` asynchron (Topic)

```html
<c4-container>
  Kundin [person]
  Shop:
    Web-Shop [web]: Vue.js · Katalog und Kasse
    Bestell-API: .NET · Bestellungen
    Bestell-DB [db]: PostgreSQL
    Web-Shop -> Bestell-API: REST
    Bestell-API -> Bestell-DB: liest und schreibt
  Kundin -> Web-Shop: bestellt
  Bestell-API --> order.created [topic]: veröffentlicht
</c4-container>
```

### c4-context – C4-Kontext

Systemkontext – Personen, das eigene System und Nachbarsysteme. Wer benutzt das System und mit welchen anderen Systemen spricht es? Der Einstieg in jede Architektur-Doku.

- `Name [person]` Person
- `Name [extern]` Extern
- `Name [db]` Datenbank
- `A --> B` asynchron

```html
<c4-context>
  Kunde [person]: kauft im Shop
  Kunde -> Shop: bestellt
  Shop -> Zahlungsanbieter [extern]: zieht Betrag ein
</c4-context>
```

### card – Karte

Kachel mit Titel und beliebigem Inhalt. Hinweise, Warnungen oder zusammengehörige Infos optisch abgrenzen.

Attribute: `title`, `tone` (neutral | info | warnung | gefahr | erfolg)

- `<card title="…">Text</card>` Karte mit Titel; Inhalt darf Markdown und HTML sein
- `tone="warnung"` info, warnung, gefahr, erfolg

```html
<card title="Hinweis" tone="info">
  Inhalt mit **Markdown** oder <em>HTML</em>.
</card>
```

### classes – Klassendiagramm

Klassen mit Attributen/Methoden und Beziehungen. Fachliche Begriffe, Datenmodelle oder Code-Strukturen und ihre Beziehungen zeigen.

- `Bestellung: ⏎ +nummer: string ⏎ +summe(): Geld` Klasse mit Attributen und Methoden (eingerückt)
- `Name [interface]` «interface»
- `Name [abstract]` «abstract»
- `Name [enum]` «enum»
- `A ..> B` Abhängigkeit
- `A <|-- B` Vererbung
- `A *-- B` Komposition
- `A o-- B` Aggregation
- `Name: ⏎ Eintrag ⏎ Eintrag` Einträge im Element (eingerückt)

```html
<classes>
  Bestellung:
    +nummer: string
    +summe(): Geld
  Position:
    +menge: int
  Bestellung *-- Position: 1..*
</classes>
```

### code-file – Code aus dem Repo

Bindet eine Quelldatei oder einen Zeilenbereich daraus ein, immer im aktuellen Stand. Pfad relativ zur Seite, darf bis zum Git-Root hinauf.

Attribute: `src`, `lines`, `title`

```html
<code-file src="../src/Beispiel.cs" lines="1-20"></code-file>
```

### columns – Spalten

Inhalte nebeneinander; jedes Element ist eine Spalte. Mehrere Karten, Kennzahlen oder Diagramme nebeneinander stellen.

Attribute: `widths`, `gap` (s | m | l)

- `<columns> ⏎ <card>…</card> ⏎ <card>…</card> ⏎ </columns>` jedes Element ist eine Spalte
- `widths="2fr 1fr"` Spaltenbreiten

```html
<columns>
  <card title="Links">Inhalt</card>
  <card title="Rechts">Inhalt</card>
</columns>
```

### eventstorming – Eventstorming

Ablauf einer Domäne aus Ereignissen, Befehlen, Aggregaten und Regeln. Wie läuft ein Geschäftsprozess fachlich ab und wer löst was aus?

- `Name [actor]` Akteur
- `Name [command]` Command
- `Name [event]` Domain Event
- `Name [aggregate]` Aggregat
- `Name [policy]` Policy
- `Name [readmodel]` Read Model
- `Name [system]` Externes System
- `Name [hotspot]` Hotspot
- `A --> B` liest

```html
<eventstorming>
  Kundin [actor] -> Retoure anmelden [command]
  Retoure anmelden -> Retoure [aggregate]
  Retoure -> Retoure angemeldet [event]
  Retoure angemeldet -> Bei Eingang prüfen [policy]
  Bei Eingang prüfen -> Gutschrift buchen [command]
  Gutschrift buchen -> Sage [system]
  Sage -> Gutschrift gebucht [event]
  Kundin --> Retourenstatus [readmodel]
  Wer prüft Sonderfälle? [hotspot]
</eventstorming>
```

### flow – Ablauf

Ablauf oder Zustände mit Übergängen. Prozesse, Statusmodelle oder Entscheidungswege Schritt für Schritt darstellen.

- `Name [start]` Start
- `Name [ende]` Ende
- `Name [frage]` Entscheidung
- `Name [fehler]` Fehler
- `A --> B` optional / später

```html
<flow>
  Eingang [start] -> Prüfung
  Prüfung [frage] -> Versand: ok
  Prüfung -> Klärung: unklar
  Versand -> Fertig [ende]
</flow>
```

### kpi – Kennzahl

Eine Zahl mit Beschriftung und Trend. Eine wichtige Zahl hervorheben, z. B. in einer Übersicht oder auf einem Board.

Attribute: `label`, `value`, `unit`, `trend`, `status` (neutral | gut | warnung | schlecht), `note`

- `<kpi label="…" value="…"></kpi>` Beschriftung und Wert
- `trend="+6 %" status="gut"` Trend und Bewertung (gut, warnung, schlecht)
- `unit="ms" note="…"` Einheit und Hinweis

```html
<kpi label="Bestellungen heute" value="1.284" trend="+6 %" status="gut"></kpi>
```

### pipeline – Pipeline

Verarbeitungsketten – Schritte in Reihenfolge mit einem Messwert je Schritt. Mehrere Ketten aus Verarbeitungsschritten vergleichen, z. B. welcher Schritt wie oft etwas ändert.

Attribute: `unit`, `max`

- `Kette: Beschreibung ⏎ Schritt A ⏎ Schritt B: 42` Kette mit Schritten (eingerückt), Wert nach dem Doppelpunkt
- `Schritt: 42 – Hinweis` Wert und Hinweis (erscheint beim Darüberfahren)
- `Schritt [extern]` ↗ ruft externen Dienst
- `Schritt [ki]` ✦ KI-Modell
- `Schritt [pruefung]` ✓ prüft nur, ändert nichts
- `unit="% geändert" max="100"` Einheit und voller Balken

```html
<pipeline unit="% geändert">
  Inland: DE, 1.200 Läufe
    Normalisieren: 12
    Straße prüfen [extern]: 64 – Abgleich mit Referenzdaten
    Plausibilität [ki, pruefung]
  Ausland: alle anderen Länder
    Normalisieren: 9
    Geocoding [extern]: 31
</pipeline>
```

### sequence – Sequenzdiagramm

Nachrichten zwischen Beteiligten in zeitlicher Reihenfolge. Wer ruft wen in welcher Reihenfolge auf? Für Schnittstellen, Event-Flüsse und Fehlerfälle.

Attribute: `numbered` (nein | ja)

- `A -> B: Aufruf` synchrone Nachricht (Aufruf), durchgezogen
- `B --> A: Ereignis` asynchrone Nachricht oder Antwort, gestrichelt
- `A -> A: rechnet` Nachricht an sich selbst
- `== Fehlerfall ==` Abschnitt (Trennlinie mit Titel)
- `note A: Text` Notiz über einem Beteiligten; „note A, B: …“ über mehreren
- `Name [person]: Beschreibung` Beteiligter vorab, Reihenfolge = erste Nennung
- `[person] [extern] [queue] [db]` Art des Beteiligten

```html
<sequence numbered="ja">
  Shop [person]
  Shop -> API: POST /orders
  API -> DB [db]: speichern
  API --> Queue [queue]: order.created
  API --> Shop: 201 Created
</sequence>
```

### timeline – Zeitachse

Vorhaben als Balken über Monate, mit Meilensteinen und Bereichen. Roadmaps, Release- und Projektpläne – was passiert wann, und was davon ist fertig?

Attribute: `year`, `from`, `to`, `today`

- `== Bereich ==` neues Band, z. B. Team oder Thema
- `Vorhaben: Jan–Mär` Balken; auch 01-03, Q2, 2026-11 .. 2027-02
- `Vorhaben [läuft]: Q2` Status: geplant, läuft, fertig, risiko
- `  Detail` eingerückt darunter: Punkte im Tooltip
- `◆ Meilenstein: Jun` Meilenstein (auch * Name: Jun); vor dem ersten Bereich gilt er für alle
- `year="2026"` Jahr für Angaben ohne Jahr
- `from="2026-01" to="2027-06"` sichtbarer Zeitraum
- `today="aus"` Heute-Linie ausblenden (oder fester Monat, z. B. 2026-06)

```html
<timeline year="2026">
  ◆ Jahresplanung steht: Jan

  == Produkt ==
  Neue Suche [fertig]: Jan–Mär
    Filter nach Marke und Preis
  Checkout überarbeiten [läuft]: Mär–Jun
  ◆ Beta für Stammkunden: Mai

  == Betrieb ==
  Monitoring vereinheitlichen [geplant]: Q3
  Umzug Rechenzentrum [risiko]: Sep–Dez
</timeline>
```

<!-- superdoc:end -->

## Eigene Hinweise des Teams

(Dieser Teil bleibt bei jedem `superdoc docs` erhalten.)
