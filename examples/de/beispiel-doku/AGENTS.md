# Doku mit Dyadox

Dieser Ordner ist eine Dyadox-Doku: Markdown mit eingebetteten Diagrammen, die einem gemeinsamen Theme folgen.

<!-- dyadox:begin – erzeugt von `dyadox docs`, nicht von Hand ändern -->

## Regeln

- Jede Seite `X.md` darf einen Ordner `X/` haben. Größere Diagramme liegen dort als `.viz` und werden mit `![Titel](X/name.viz)` eingebettet. Eine `.viz`-Datei hat dieselbe Syntax wie eine Seite.
- Komponenten sind HTML-Tags, ihr Inhalt ist eine Kurzschreibweise (siehe unten). Markdown, Komponenten und eigenes HTML lassen sich mischen.
- Diagramme: die Diagrammtypen unten verwenden. Nur auf Seiten, die man auch auf GitHub, GitLab oder in einem anderen Markdown-Programm liest (zum Beispiel ein README), stattdessen einen ```mermaid-Block schreiben: Diese zeichnen Mermaid selbst und zeigen von den Typen unten nur den Text. Kein PlantUML und keine anderen Diagramm-Sprachen.
- Inhalt statt Darstellung: keine Farben, keine Inline-Styles. Das Aussehen kommt aus Theme und Komponenten. In eigenem CSS nur Theme-Variablen wie `var(--doc-primary)` verwenden.
- Absätze und Listenpunkte stehen in genau einer Zeile, ohne harte Umbrüche. Der Editor bricht am Rand um.
- Gleicher Name im Diagramm = gleiches Element. Soll ein Name mehrfach als eigenes Element vorkommen: `kennung = Name [tags]: Beschreibung` und mit `$kennung` verbinden.
- Code nicht kopieren, sondern einbinden: `<code-file src="../src/X.cs" lines="40-72"></code-file>`.
- Nach jeder Änderung `dyadox check <datei> --json` ausführen und alle Fehler beheben. Fehler nennen Datei, Zeile und oft einen Vorschlag.
- Diagramme mit `dyadox render <datei>` (oder `--block n` für die n-te Darstellung einer Seite) als PNG ansehen und gemeldete Überlappungen und abgeschnittene Texte beheben.
- Neue Diagrammtypen als `components/<name>.plugin.yaml` anlegen (Vorlage: ein vorhandener Typ), danach `dyadox docs` ausführen, damit diese Datei aktuell bleibt.

## Komponenten

### Für alle Diagramme mit Kästen und Pfeilen

- `A -> B` Verbindung
- `A -> B: Text` Verbindung mit Beschriftung
- `Name: Text` Element mit Beschreibung
- `Gruppe: ⏎ A -> B` Gruppe (eingerückt)
- `[Name](Seite.md): Text` Element mit Link zu seiner Doku; Pfeile nennen es nur mit Name
- `Name [@Team]` zuständiges Team; an einer Gruppe für alles darin
- `[@Team](Seite.md)` Seite des Teams, einmal im Diagramm
- `<part for="Name">…</part>` eigenes HTML im Element
- `kennung = Name [tags]: Text` und `$kennung` derselbe Name als eigenes Element
- Attribute `direction` (tb | lr) und `layout` (layered | tree | radial)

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

### c4-component – C4-Komponente

Bausteine innerhalb eines Containers – Controller, Dienste, Repositories – und ihre Abhängigkeiten. Wie ist ein einzelner Dienst innen aufgebaut? Die dritte Ebene nach Kontext und Container.

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Container: ⏎ Komponente: Technik · Aufgabe` Containergrenze mit Komponenten; Technik vorn in der Beschreibung
- `Name [api]` Schnittstelle
- `Name [repo]` Repository
- `Name [db]` Datenbank
- `Name [topic]` Topic
- `Name [container]` Anderer Container
- `Name [extern]` Extern
- `A --> B` asynchron

```html
<c4-component>
  Web-Shop [container]
  Bestell-API:
    Bestell-Controller [api]: ASP.NET · REST-Endpunkte
    Bestell-Dienst: Regeln und Preise
    Bestell-Repository [repo]: EF Core
    Bestell-Controller -> Bestell-Dienst
    Bestell-Dienst -> Bestell-Repository
  Bestell-DB [db]: PostgreSQL
  Web-Shop -> Bestell-Controller: REST
  Bestell-Repository -> Bestell-DB: SQL
  Bestell-Dienst --> order.created [topic]: veröffentlicht
</c4-component>
```

### c4-container – C4-Container

Container eines Systems – Dienste, Apps, Datenbanken, Topics – und wie sie zusammenhängen. Aus welchen laufenden Teilen besteht das System, welche Technik steckt dahinter und wer spricht mit wem? Die zweite Ebene nach dem Systemkontext.

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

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

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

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

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Bestellung: ⏎ +nummer: string ⏎ +summe(): Geld` Klasse mit Attributen und Methoden (eingerückt)
- `Bestellung "1" *-- "1..*" Position` Multiplizitäten in Anführungszeichen an den Enden
- `Name [interface]` «interface»
- `Name [abstract]` «abstract»
- `Name [enum]` «enum»
- `A -- B` Assoziation
- `A ..> B` Abhängigkeit
- `A <|-- B` Vererbung
- `A ..|> B` Realisierung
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
  Bestellung "1" *-- "1..*" Position
</classes>
```

### code-file – Code aus dem Repo

Bindet eine Quelldatei oder einen Zeilenbereich daraus ein, immer im aktuellen Stand. Pfad relativ zur Seite, darf bis zum Git-Root hinauf.

Attribute: `src`, `lines`, `title`

```html
<code-file src="../src/Beispiel.cs" lines="1-20"></code-file>
```

### columns – Spalten

Inhalte nebeneinander; Karten, Diagramme oder Text in Spalten. Mehrere Karten, Kennzahlen oder Diagramme nebeneinander stellen, oder Text neben ein Diagramm.

Attribute: `widths`, `gap` (s | m | l), `align` (oben | mittig | unten)

- `<columns> ⏎ <card>…</card> ⏎ <card>…</card> ⏎ </columns>` jedes Element ist eine Spalte
- `<columns> ⏎ <column> ⏎ Text … ⏎ </column> ⏎ <column> ⏎ <flow>…</flow> ⏎ </column> ⏎ </columns>` column enthält Markdown: Text, Listen und Diagramme in einer Spalte
- `widths="2fr 1fr"` Spaltenbreiten
- `align="mittig"` Spalten unterschiedlicher Höhe: oben, mittig oder unten

```html
<columns>
  <card title="Links">Inhalt</card>
  <card title="Rechts">Inhalt</card>
</columns>
```

### context-map – Context Map

Bounded Contexts und wie sie fachlich zusammenarbeiten (Domain-Driven Design). Zeigen, welche fachlichen Bereiche es gibt, wer von wem abhängt und wie Modelle übersetzt werden – vor dem Schnitt in Dienste.

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Upstream -> Downstream: OHS / ACL` Abhängigkeit mit Muster (OHS, PL, ACL, CF, Kunde/Lieferant)
- `Name [kern]` Kerndomäne
- `Name [unterstuetzend]` Unterstützend
- `Name [generisch]` Generisch
- `Name [extern]` Extern
- `Name [legacy]` Altsystem
- `A <-> B` Partnerschaft
- `A -- B` Shared Kernel
- `A .. B` getrennte Wege

```html
<context-map>
  Bestellung [kern]: Warenkorb, Kasse, Status
  Versand [unterstuetzend]: Sendungen, Paketdienste
  Retoure [unterstuetzend]
  Zahlung [extern]
  Katalog [generisch]
  Bestellung -> Versand: OHS / ACL
  Katalog -> Bestellung: PL
  Zahlung -> Bestellung: CF
  Bestellung <-> Retoure: Partnerschaft
</context-map>
```

### decisions – Entscheidungstabelle

Geschäftsregeln als Tabelle aus Bedingungen und Ergebnissen, geprüft auf Lücken und Widersprüche. Regeln festhalten, die Fachbereich und Entwicklung gleich lesen sollen, z. B. Versandkosten, Rabatte oder Freigaben.

Attribute: `policy` (unique | first)

- `| Kundentyp | Betrag | → Versand |` Kopfzeile: Bedingungen, dann Ergebnisse mit „→“
- `| Neu | < 50 | Standard |` eine Regel je Zeile
- `-` egal (passt immer)
- `< 50 · >= 50 · 50..100` Zahlenbedingungen (Einheit dahinter erlaubt)
- `DE, AT · nicht DE` Werteliste, verneint
- `policy="first"` erste passende Regel gilt; Überschneidungen sind dann gewollt

```html
<decisions>
  | Kundentyp | Bestellwert | → Versand | → Rabatt |
  |-----------|-------------|-----------|----------|
  | Neu       | < 50 €      | 4,95 €    | 0 %      |
  | Neu       | >= 50 €     | frei      | 5 %      |
  | Stamm     | -           | frei      | 10 %     |
</decisions>
```

### deployment – Deployment

Wo läuft was – Umgebungen, Cluster, Namespaces, Server und die Verbindungen dazwischen. Betrieb und Infrastruktur zeigen, z. B. auf welchem Cluster ein Dienst läuft, wie viele Instanzen es gibt und welche Ports offen sind.

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Produktion [umgebung]: ⏎ prod-1 [cluster]: ⏎ Dienst: 3× · .NET 8` Umgebungen, Cluster und Namespaces verschachtelt, ihre Art in Klammern als Marke am Titel; Instanzen und Technik in der Beschreibung
- `Name [lb]` Load Balancer
- `Name [db]` Datenbank
- `Name [queue]` Broker
- `Name [job]` Job
- `Name [speicher]` Speicher
- `Name [person]` Nutzer
- `Name [extern]` Extern
- `Name [umgebung]` Umgebung
- `Name [zone]` Zone
- `Name [cluster]` Cluster
- `Name [namespace]` Namespace
- `Name [knoten]` Rechenknoten
- `A --> B` asynchron / Replikation

```html
<deployment>
  Kundin [person]
  Produktion [umgebung]:
    prod-1 [cluster]:
      shop [namespace]:
        Ingress [lb]: nginx · :443
        Web-Shop: 2× · Vue.js
        Bestell-API: 3× · .NET 8
        Ingress -> Web-Shop
        Ingress -> Bestell-API: /api
    Datenbank-Server [knoten]:
      Bestell-DB [db]: PostgreSQL 16 · primär
      Bestell-DB-Replik [db]: PostgreSQL 16 · lesend
      Bestell-DB --> Bestell-DB-Replik: Streaming-Replikation
  Kundin -> Ingress: HTTPS
  Bestell-API -> Bestell-DB: :5432
</deployment>
```

### erd – ER-Diagramm

Tabellen mit Spalten und Beziehungen samt Kardinalität. Datenbank-Schemata zeigen – welche Tabellen es gibt, welche Spalten sie haben und wie sie über Schlüssel zusammenhängen.

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Tabelle: ⏎ id: uuid PK ⏎ name: text` Tabelle mit Spalten (eingerückt); PK/FK ans Ende schreiben
- `Kunde --< Bestellung: gibt auf` Krähenfuß zeigt auf die „viele“-Seite, der Strich auf die „eins“-Seite; die Linie setzt am FK an, der nach der anderen Tabelle heißt (kunde_id)
- `Name [schwach]` Schwache Entität
- `Name [view]` View
- `Name [extern]` Fremdes Schema
- `A -- B` eins zu eins
- `A --< B` eins zu viele
- `A >--< B` viele zu viele
- `A ..< B` eins zu viele, optional
- `Name: ⏎ Eintrag ⏎ Eintrag` Einträge im Element (eingerückt)

```html
<erd>
  Kunde:
    id: uuid PK
    email: text
  Bestellung:
    id: uuid PK
    kunde_id: uuid FK
    angelegt: timestamptz
  Position:
    bestellung_id: uuid FK
    artikel_id: uuid FK
    menge: int
  Kunde --< Bestellung: gibt auf
  Bestellung --< Position [schwach]: enthält
</erd>
```

### eventstorming – Eventstorming

Ablauf einer Domäne aus Ereignissen, Befehlen, Aggregaten und Regeln. Wie läuft ein Geschäftsprozess fachlich ab und wer löst was aus? Um das Ergebnis eines Eventstorming-Workshops festzuhalten.

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Name [akteur]` Akteur
- `Name [befehl]` Command
- `Name [ereignis]` Domain Event
- `Name [aggregat]` Aggregat
- `Name [regel]` Policy
- `Name [lesemodell]` Read Model
- `Name [extern]` Externes System
- `Name [hotspot]` Hotspot
- `A --> B` liest

```html
<eventstorming>
  Leserin [akteur] -> Buch vormerken [command]
  Buch vormerken -> Vormerkung [aggregat]
  Vormerkung -> Buch vorgemerkt [event]
  Buch vorgemerkt -> Bei Rückgabe benachrichtigen [policy]
  Bei Rückgabe benachrichtigen -> Abholung ankündigen [command]
  Abholung ankündigen -> Mailversand [extern]
  Mailversand -> Leserin benachrichtigt [event]
  Leserin --> Verfügbarkeit [readmodel]
  Wie lange bleibt ein Buch liegen? [hotspot]
</eventstorming>
```

### flow – Ablauf

Ablauf oder Zustände mit Übergängen. Prozesse, Statusmodelle oder Entscheidungswege Schritt für Schritt darstellen.

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Name [start]` Start
- `Name [ende]` Ende
- `Name [frage]` Entscheidung
- `Name [db]` Datenbank
- `Name [dokument]` Dokument
- `Name [person]` Person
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

### gantt – Gantt-Diagramm

Aufgaben als Balken über Tage und Wochen, eine Zeile je Aufgabe, mit Abhängigkeiten. Wer macht was wann, und was wartet worauf? Für Sprints, Releases, Umzüge und andere Vorhaben über Tage und Wochen.

Attribute: `year`, `from`, `to`, `today`, `scale` (tag | woche | monat | quartal | jahr)

- `== Bereich ==` neues Band, z. B. Team oder Thema
- `Aufgabe: 1. Mär – 12. Mär` Balken, Enddatum eingeschlossen; auch 2027-03-01 .. 2027-03-12, ein einzelner Tag oder ganze Monate wie Mär–Apr
- `Aufgabe [läuft]: 8. Mär – 12. Mär` Status: geplant, läuft, fertig, risiko
- `  Detail` eingerückt darunter: Punkte im Tooltip
- `◆ Release: 29. Mär` Meilenstein (auch * Name: Jun); vor dem ersten Bereich gilt er für alle
- `Bauen -> Testen` Abhängigkeit: Linie vom Ende des einen zum Anfang des anderen Balkens, rot, wenn er zu früh beginnt
- `year="2027"` Jahr für Angaben ohne Jahr
- `from="2027-03-01" to="2027-04-30"` sichtbarer Zeitraum
- `today="aus"` Heute-Linie ausblenden (oder fester Monat, z. B. 2026-06)
- `scale="week"` Einteilung der Achse: Tag, Woche, Monat, Quartal oder Jahr; leer = nach Breite

```html
<gantt year="2027">
  == Checkout ==
  Entwurf [fertig]: 1. Mär – 5. Mär
  Bauen [läuft]: 8. Mär – 19. Mär
    Erst Bezahlung, dann Gutscheine
  Testen [geplant]: 22. Mär – 26. Mär
  ◆ Release: 29. Mär

  == Betrieb ==
  Monitoring [risiko]: 10. Mär – 19. Mär
  Lasttest [geplant]: 22. Mär – 24. Mär

  Entwurf -> Bauen -> Testen -> Release
  Monitoring -> Lasttest
</gantt>
```

### git-graph – Git-Graph

Branches, Commits, Merges und Cherry-Picks in zeitlicher Reihenfolge. Wie kommen Änderungen ins Produkt? Eine Branching-Strategie, ein Release oder einen Hotfix erklären.

Attribute: `direction` (lr | tb)

- `main: Suche ergänzt` Commit auf einem Branch; vom zuerst genannten Branch geht alles aus, ohne Text erscheint nur der Punkt
- `main -> develop` neuer Branch, wenn es „develop“ noch nicht gibt
- `develop -> main: Release` Merge, wenn es „main“ schon gibt; der Text ist optional
- `main --> develop: Login repariert` Cherry-Pick: übernimmt den Commit „Login repariert“ von „main“; ohne Text den letzten
- `develop -> main [v1.0]` Tag, am Ende jedes Commits, Merges oder Cherry-Picks
- `direction="tb"` lr = nach rechts, tb = nach unten mit den Texten neben dem Graphen; leer = nach Breite

```html
<git-graph>
  main: Erste Version [v1.0]
  main -> develop
  develop: Suche ergänzt
  develop -> feature/login
  feature/login: Login-Formular
  main -> hotfix
  hotfix: Checkout repariert
  hotfix -> main [v1.0.1]
  hotfix -> develop
  feature/login -> develop
  develop -> main: Release [v1.1]
</git-graph>
```

### impact-map – Impact Map

Vom Ziel über Akteure und gewünschte Wirkung zu den Lieferungen. Begründen, warum etwas gebaut wird – welches Ziel, wessen Verhalten soll sich ändern, und welche Lieferung soll das bewirken? Gut für Roadmaps und Priorisierung.

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Ziel [ziel] -> Akteur [akteur]` jede Ebene bekommt ihre Art; Pfeile zeigen nach rechts zur nächsten Ebene
- `Name [ziel]` Ziel (Warum?)
- `Name [akteur]` Akteur (Wer?)
- `Name [wirkung]` Wirkung (Wie?)
- `Name [lieferung]` Lieferung (Was?)
- `A --> B` Annahme

```html
<impact-map>
  Retourenquote -20 % [ziel]
  Retourenquote -20 % -> Kundin [akteur]
  Retourenquote -20 % -> Service-Team [akteur]
  Kundin -> wählt die richtige Größe [wirkung]
  Kundin -> meldet Mängel vor dem Rückversand [wirkung]
  Service-Team -> klärt Fälle ohne Rücksendung [wirkung]
  wählt die richtige Größe -> Größenberater [lieferung]
  wählt die richtige Größe --> mehr Produktfotos [lieferung]
  meldet Mängel vor dem Rückversand -> Foto-Upload im Retourenportal [lieferung]
  klärt Fälle ohne Rücksendung -> Teilerstattung per Klick [lieferung]
</impact-map>
```

### journey – Customer Journey

Phasen einer Kundenreise mit Aktionen, Schmerzpunkten, Chancen und Stimmungskurve. Das Erlebnis einer Person über alle Schritte zeigen und sehen, wo es hakt und wo es Chancen gibt.

- `Phase: Beschreibung ⏎ Tun: vergleicht Preise` Phasen ohne Einrückung, Zeilen eingerückt als „Zeile: Inhalt“
- `  Stimmung: 3` Zeile nur mit Zahlen → Kurve mit Gesichtern (1 bis 5 oder eigene Skala)
- `  Schmerz: … ⏎ Chance: …` Zeilen mit Schmerz/Problem rot, mit Chance/Idee grün hinterlegt
- `  Tun: erstens ⏎ Tun: zweitens` gleiche Zeile mehrfach = Aufzählung

```html
<journey>
  Entdecken: Instagram, Google
    Tun: sieht Werbung, vergleicht Preise
    Schmerz: zu viele ähnliche Artikel
    Stimmung: 3
  Bestellen
    Tun: wählt Größe, bezahlt
    Schmerz: unsicher bei der Größe
    Chance: Größenberater
    Stimmung: 2
  Erhalten
    Tun: packt aus
    Stimmung: 4
  Zurücksenden
    Tun: druckt Label
    Schmerz: kein Drucker
    Chance: QR-Code statt Label
    Stimmung: 1
</journey>
```

### kpi – Kennzahl

Eine Zahl mit Beschriftung und Trend. Eine wichtige Zahl hervorheben, z. B. in einer Übersicht oder auf einem Board.

Attribute: `label`, `value`, `unit`, `trend`, `history`, `status` (neutral | gut | warnung | schlecht), `note`

- `<kpi label="…" value="…"></kpi>` Beschriftung und Wert
- `trend="+6 %" status="gut"` Trend und Bewertung (gut, warnung, schlecht)
- `history="12, 15, 14, 18"` Frühere Werte als kleine Linie (Sparkline)
- `unit="ms" note="…"` Einheit und Hinweis

```html
<kpi label="Bestellungen heute" value="1.284" trend="+6 %" status="gut"></kpi>
```

### matrix – 2×2-Matrix

Einträge nach zwei Werten in vier Quadranten, z. B. Nutzen und Aufwand. Priorisieren – was bringt viel bei wenig Aufwand, was frisst nur Zeit?

Attribute: `x`, `y`, `quadrants`, `max`

- `Eintrag: 3, 8` x-Wert, y-Wert (0 bis max)
- `Eintrag: 3, 8 – Notiz` Notiz erscheint beim Darüberfahren
- `Eintrag [r2]: 6, 7` erste Art bestimmt die Farbe (Legende)
- `x="Aufwand" y="Nutzen" quadrants="Quick Wins, Große Projekte, Lückenfüller, Zeitfresser"` Achsen und Quadranten (oben links, oben rechts, unten links, unten rechts)

```html
<matrix x="Aufwand" y="Nutzen" quadrants="Quick Wins, Große Projekte, Lückenfüller, Zeitfresser">
  Größenberater: 3, 8 – Daten liegen schon vor
  Foto-Upload: 6, 7
  QR-Code statt Label: 2, 6
  Neues Design: 9, 4
  Newsletter-Umfrage: 2, 2
</matrix>
```

### messaging – Messaging

Wer veröffentlicht welches Event in welches Topic, und wer hört zu. Ereignisgetriebene Abläufe zeigen – Producer, Topics, Subscriptions und Consumer, etwa mit Pulsar oder Kafka.

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Dienst -> topic.name [topic]: EventName` Dienst veröffentlicht ein Event
- `topic.name -> Dienst: sub name` Dienst abonniert das Topic
- `Name [topic]` Topic
- `Name [dlq]` Dead Letter
- `Name [db]` Datenbank
- `Name [extern]` Extern
- `A ..> B` bei Fehler

```html
<messaging>
  Bestell-API -> order.created [topic]: OrderCreated
  order.created -> Versand-Dienst: sub versand
  order.created -> Rechnungs-Dienst: sub rechnung
  Rechnungs-Dienst ..> order.created.dlq [dlq]: nach 3 Versuchen
</messaging>
```

### mindmap – Mindmap

Ein Thema in der Mitte, Gedanken als Äste darum herum. Ideen sammeln und ordnen, ein Thema auffächern oder einen Überblick vor dem Schreiben gewinnen.

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Thema [mitte] ⏎ Thema -- Ast [ast] ⏎ Ast -- Gedanke` Mitte, Hauptäste und Gedanken; „..“ für lose Verbindungen quer
- `Name [mitte]` Mitte
- `Name [ast]` Hauptast
- `Name [offen]` offene Frage
- `A -- B` Ast
- `A .. B` lose verbunden

```html
<mindmap>
  Kundenportal [mitte]
  Kundenportal -- Bestellungen [ast]
  Kundenportal -- Retouren [ast]
  Kundenportal -- Konto [ast]
  Bestellungen -- Status verfolgen
  Bestellungen -- Rechnung laden
  Retouren -- Label drucken
  Retouren -- Foto hochladen
  Retouren -- Abholung? [offen]
  Konto -- Adressen
  Konto -- Newsletter
</mindmap>
```

### risk-matrix – Risikomatrix

Risiken nach Eintrittswahrscheinlichkeit und Schaden. Technische Risiken und Schulden einschätzen (arc42 Kapitel 11) – was ist wahrscheinlich und teuer?

Attribute: `x`, `y`, `quadrants`, `max`

- `Eintrag: 3, 8` x-Wert, y-Wert (0 bis max)
- `Eintrag: 3, 8 – Notiz` Notiz steht in der Liste unter dem Raster
- `x="Wahrscheinlichkeit" y="Schaden" max="5"` Achsen; Werte von 0 bis max werden auf fünf Stufen gerundet (mit max="5" auf die nächste ganze Zahl)

```html
<risk-matrix x="Wahrscheinlichkeit" y="Schaden" max="5">
  Paketdienst-API fällt aus: 3, 4 – kein zweiter Anbieter
  Datenbank voll: 1, 5
  Zertifikat wird ungültig: 4, 2 – Erinnerung fehlt
  Alte Bibliothek: 4, 3
</risk-matrix>
```

### states – Zustandsautomat

Zustände eines Objekts und die Übergänge dazwischen, mit Bedingung und Aktion. Statusmodelle genau festhalten, z. B. einer Bestellung oder Retoure – welcher Übergang ist erlaubt, unter welcher Bedingung, und was passiert dabei?

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Neu -> Bezahlt: Zahlung eingegangen [Betrag stimmt] / Mail senden` Übergang mit Ereignis, Bedingung in [ ] und Aktion nach /
- `Start [start] -> Neu` Startpunkt; „Ende [ende]“ für den Endpunkt
- `Name [start]` Startpunkt
- `Name [ende]` Endpunkt
- `Name [fehler]` Fehlerzustand
- `Name [warten]` Wartet
- `A --> B` automatisch / zeitgesteuert

```html
<states>
  Start [start] -> Neu
  Neu -> Bezahlt: Zahlung da / Lager informieren
  Neu --> Storniert: nach 14 Tagen
  Bezahlt -> Versendet: [verpackt] / Mail an Kunde
  Versendet -> Klärung [fehler]: Adresse falsch
  Versendet -> Zugestellt
  Klärung --> Storniert: nicht erreichbar
  Zugestellt -> Ende [ende]
  Storniert -> Ende
</states>
```

### story-map – User Story Map

Aktivitäten und Schritte als Rückgrat, darunter die Stories nach Release geschnitten. Ein Produkt aus Sicht der Nutzer planen – was gehört ins erste Release, was kommt später, und fehlt ein Schritt?

Attribute: `releases`

- `Aktivität: ⏎ Schritt ⏎ Story [mvp]` drei Ebenen durch Einrückung; die Art in [ ] ist das Release
- `Story: Beschreibung` Beschreibung erscheint klein unter der Story
- `Story [mvp, fertig]` Status: fertig ✓, in-arbeit ◐, risiko ⚠
- `releases="mvp=Erste Version, r2=Später"` Reihenfolge und Namen der Release-Scheiben

```html
<story-map releases="mvp=Erste Version, r2=Release 2">
  Finden:
    Suchen
      Volltextsuche [mvp]
      Filter nach Größe [r2]
    Stöbern
      Kategorien [mvp, fertig]
  Kaufen:
    Warenkorb
      Artikel ablegen [mvp]
    Bezahlen
      Rechnung [mvp]
      PayPal [r2, risiko]: Vertrag noch offen
</story-map>
```

### swimlane – Swimlane

Ablauf über mehrere Beteiligte, je Rolle oder Team eine Bahn. Übergaben zwischen Rollen, Teams oder Systemen zeigen – wer macht welchen Schritt, wo wechselt die Verantwortung?

Attribute: `direction` (tb | lr), `layout` (layered | tree | radial | list), `look` (klar | einfarbig | skizze), `legend` (ja | nein)

- `Bahn: ⏎ Schritt ⏎ Schritt` Bahn (Rolle, Team, System) mit ihren Schritten, eingerückt
- `Name [start]` Start
- `Name [ende]` Ende
- `Name [frage]` Entscheidung
- `Name [system]` Automatisch
- `A --> B` Nachricht / Übergabe

```html
<swimlane>
  Mitarbeiterin:
    Urlaub beantragt [start]
    Abgelehnt [ende]
    Urlaub eingetragen [ende]
  Teamleitung:
    Vertretung geklärt [frage]
    Freigeben
  Personal:
    Resturlaub buchen [system]
  Urlaub beantragt -> Vertretung geklärt
  Vertretung geklärt -> Abgelehnt: nein
  Vertretung geklärt -> Freigeben: ja
  Freigeben --> Resturlaub buchen
  Freigeben --> Urlaub eingetragen
</swimlane>
```

### timeline – Zeitachse

Vorhaben als Balken über Monate, mit Meilensteinen und Bereichen. Roadmaps, Release- und Projektpläne – was passiert wann, und was davon ist fertig?

Attribute: `year`, `from`, `to`, `today`, `scale` (tag | woche | monat | quartal | jahr)

- `== Bereich ==` neues Band, z. B. Team oder Thema
- `Vorhaben: Jan–Mär` Balken; auch 01-03, Q2, 2026-11 .. 2027-02
- `Vorhaben [läuft]: Q2` Status: geplant, läuft, fertig, risiko
- `  Detail` eingerückt darunter: Punkte im Tooltip
- `◆ Meilenstein: Jun` Meilenstein (auch * Name: Jun); vor dem ersten Bereich gilt er für alle
- `Neue Suche -> Checkout` Abhängigkeit: Linie vom Ende des einen zum Anfang des anderen Balkens, rot, wenn er zu früh beginnt
- `year="2026"` Jahr für Angaben ohne Jahr
- `from="2026-01" to="2027-06"` sichtbarer Zeitraum
- `today="aus"` Heute-Linie ausblenden (oder fester Monat, z. B. 2026-06)
- `scale="quarter"` Einteilung der Achse: Tag, Woche, Monat, Quartal oder Jahr; leer = nach Breite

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

### web-panel – Web-Panel

Zeigt eine Webseite (Grafana, ein Ticket-Board, eine Statusseite) in einem Rahmen in der Seite. Eine Live-Ansicht neben dem Text halten, der sie erklärt, statt eines Bildschirmfotos, das veraltet.

Attribute: `src`, `title`, `height`

```html
<web-panel src="https://grafana.example.com/d/abc?kiosk" title="Bestellungen" height="420"></web-panel>
```

<!-- dyadox:end -->

## Eigene Hinweise des Teams

(Dieser Teil bleibt bei jedem `dyadox docs` erhalten.)
