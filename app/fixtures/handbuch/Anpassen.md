# Anpassen

Dir gefällt ein Diagramm nicht, oder dir fehlt eine Darstellung? Dann änderst du sie. Kein Diagrammtyp ist fest eingebaut: Jeder Typ, den du in diesem Handbuch siehst, ist eine Datei in deinem Doku-Ordner. Du kannst jeden ändern, löschen oder neue dazulegen.

Zwei Stellen legen fest, wie die ganze Doku aussieht. Beide sind normale Dateien im Doku-Ordner und erscheinen im Baum unter „Diagrammtypen“, nicht zwischen den Seiten.

| Datei | Inhalt |
|---|---|
| `theme.css` | Farben, Schriften, Abstände als CSS-Variablen |
| `components/**/*.plugin.yaml` | eigene Diagrammtypen und angepasste eingebaute Typen; Unterordner wie `components/architektur/` sind Kategorien |

## Das Theme

Dieses Handbuch hat ein eigenes `theme.css`. Darin stehen nur die Werte, die vom Standard abweichen:

```css
:root {
  --doc-primary: #0f766e;   /* Hauptfarbe: Links, Hervorhebungen */
  --doc-system: #1e5aa8;    /* eigene Systeme in Diagrammen */
  --doc-radius: 10px;       /* Ecken */
}
```

Die Grautöne rechnet Dyadox aus drei Eingaben: `--doc-hue` (Grundton als OKLCH-Farbton, Standard 270), `--doc-primary` (Akzent) und `--doc-contrast` (0 normal, 1 hoch; bei der Systemeinstellung „mehr Kontrast“ automatisch 1). Flächen, Linien und `--doc-muted` sind Mischungen aus `--doc-bg` und `--doc-text`, Personen haben die Farbe von `--doc-primary`. Setzt du einen dieser Werte selbst, gilt dein Wert.

Wichtige Variablen: `--doc-primary`, `--doc-system`, `--doc-person`, `--doc-external`, `--doc-success`, `--doc-warning`, `--doc-danger`, `--doc-bg`, `--doc-surface`, `--doc-text`, `--doc-muted`, `--doc-border`, `--doc-font`, `--doc-font-mono`, `--doc-radius`, `--doc-radius-s`, `--doc-node-radius`, `--doc-series-1` … `--doc-series-4`, `--doc-series-ink` (Schrift der Werte in Balken, schwarz).

Für gefüllte Flächen mit Schrift darauf (Teilnehmer im Sequenzdiagramm, Kopfzeilen der Story-Map, Endknoten) gibt es je Rolle ein Paar: `--doc-<rolle>-fill` ist die Fläche, `--doc-<rolle>-ink` die Schrift darauf. Rollen: `primary`, `person`, `system`, `external`, `success`, `warning`, `danger`, `dark`. Ohne eigene Werte ist die Fläche die Farbe der Rolle (`--doc-person-fill` = `--doc-person`) und die Schrift `--doc-on-primary`: weiß im hellen, fast schwarz im dunklen Design, wo die Farben hell sind. Bleibt eine Farbe im dunklen Design dunkel, setz dort die Schrift selbst, z. B. `--doc-system-ink: #fff;`. Jedes Paar braucht mindestens 4,5 : 1, hell und dunkel; `dyadox render` meldet ein zu schwaches Paar mit den Namen der Variablen und dem Farbschema. Eigenes HTML nutzt die Paare genauso: `background: var(--doc-primary-fill); color: var(--doc-primary-ink);`.

<card title="Probier's aus" tone="erfolg">
Öffne <code>theme.css</code> im Doku-Ordner mit einem Texteditor und setz <code>--doc-primary</code> auf <code>#c2410c</code>. Dyadox übernimmt die Farbe sofort, ohne Neuladen.
</card>

## Einen vorhandenen Typ ändern

So öffnest du die Datei eines Typs:

- Im Auswahl-Dialog (**＋ Diagramm**) den Typ wählen und **✎ Typ anpassen** klicken, oder
- im Baum unter „Diagrammtypen“ die Datei anklicken, z. B. `prozesse/flow.plugin.yaml` für `<flow>`.

Es öffnet sich die **Werkstatt** mit Live-Vorschau. Jede Änderung wirkt sofort auf alle Seiten, die den Typ benutzen. Enthält die Datei einen Fehler, zeigt die Werkstatt die Zeile an, und bis zur Korrektur gilt die letzte funktionierende Fassung.

### Wo wird der Typ benutzt?

Im Baum steht neben jedem Diagrammtyp, wie oft er in der Doku vorkommt. Eine blasse 0 heißt: nirgends verwendet. In der Werkstatt steht ganz unten **Verwendungen in der Doku** mit allen Stellen (Datei, Zeile, Überschrift), zehn pro Seite. Ein Klick auf „N Verwendungen“ oben springt dorthin. Klappst du eine Stelle auf, zeichnet sie sich bei jeder Änderung an der Beschreibung live neu. Mit **Alle anzeigen** (bei mehreren Seiten: **Diese Seite anzeigen**) siehst du so vor dem Speichern, ob irgendwo etwas kaputtgeht. Meldet die Prüfung des Typs an einer Stelle ein Problem, steht dort ein rotes Warnzeichen. **Öffnen** springt zur Stelle in der Seite.

Die **Vorschau** zeigt sonst das Beispiel aus `template`. Über die Auswahl daneben kannst du stattdessen eine Stelle aus der Doku nehmen, etwa ein großes echtes Diagramm. Code-Blöcke und Inline-Code wie `<flow>` in einer Anleitung zählen nicht als Verwendung.

Typische Änderungen am Ablauf `<flow>`:

```yaml
tags:
  start: { label: Start, color: success, shape: pill }
  frage: { label: Entscheidung, color: system, shape: hexagon }   # andere Farbe
  extern: { label: Fremdsystem, color: external }              # neue Art [extern]
arrows:
  "->": { label: Übergang }
  "-->": { label: optional / später, dashed: true }
  "..>": { label: Datenübergabe, dashed: true }                # neuer Pfeil
```

Danach kannst du in jedem Ablauf `Paketdienst [extern]` und `A ..> B` schreiben. Autovervollständigung und Spickzettel kennen die neuen Arten und Pfeile sofort.

<card title="Etwas kaputt gemacht?" tone="info">
Löschst du die Datei, verschwindet der Typ aus der Doku. Zurück holst du ihn mit <b>+ Diagrammtyp</b> → <b>Beispiel übernehmen</b>. Dort stehen alle mitgelieferten Typen, die gerade nicht in der Doku liegen, im Originalzustand.
</card>

## Ein eigener Baustein

Im Ordner `components/` liegt `status.plugin.yaml`. Es definiert den Tag `<status>` aus HTML und CSS, ganz ohne Programmcode:

<status stand="fertig">Handbuch gelesen</status>
<status stand="läuft">Erste eigene Seite</status>
<status stand="offen">Eigenen Diagrammtyp bauen</status>

## Ein eigener Diagrammtyp

Diagrammtypen mit Kästen und Pfeilen sind ebenfalls nur Beschreibungsdateien. Sie legen fest, welche Arten (`[tag]`) es gibt, wie sie aussehen und welche Pfeile erlaubt sind. Ein neuer Typ bekommt Graph-Editor, Autovervollständigung, Spickzettel und Auswahl-Dialog automatisch.

So geht's:

1. Im Baum unten **+ Diagrammtyp** (oder im Auswahl-Dialog **Neuer Typ …**).
2. **Diagramm** (Kästen und Pfeile) oder **Baustein** (Attribute und HTML wie `<status>`) wählen und einen Namen vergeben.
3. Es öffnet sich die **Werkstatt** mit einer kommentierten Vorlage und einer Live-Vorschau.
4. Die **Felder-Hilfe** in der Werkstatt erklärt jedes Feld.

Ein kleines Beispiel:

```yaml
name: netz
title: Netzplan
icon: network
description: Rechner und Verbindungen
direction: lr
node: { color: surface, shape: box }
tags:
  server: { label: Server, color: system }
  firewall: { label: Firewall, color: danger }
arrows:
  "->": { label: Verbindung }
  "-->": { label: VPN, dashed: true }
template: |
  Internet [firewall] -> Web [server]: 443
  Web --> Backup [server]
```

Als `icon` passt der Name eines App-Icons, etwa `network`, `chart` oder `workflow`, oder eines der Diagramm-Icons wie `flow`, `erd` oder `swimlane`. Die **Felder-Hilfe** listet alle. Emojis gehen auch, passen aber optisch nicht zu den anderen Icons.

Die Form einer Art wählt `shape`: `box` (Standard), `pill` und `circle`, dazu `hexagon` für Entscheidungen, `cylinder` für Datenbanken und Speicher, `queue` für Warteschlangen, `person` und `document`. Die Farbe aus `color` füllt auch diese Formen. Auch eine Gruppe kann eine Art tragen (`Produktion [umgebung]:`): Ihr `kind` steht dann als Marke neben dem Titel der Gruppe, wie beim [Deployment](Darstellungen/Diagramme.md#deployment).

Diese Felder ändern die Anordnung: `layout` wählt zwischen `layered` (Schichten, Standard), `tree` (kompakter Baum), `radial` (Äste rechts und links der Mitte, wie die [Mindmap](Darstellungen/Diagramme.md#mindmap)) und `list` (eingerückte Liste, wie der [Dateibaum](Darstellungen/Diagramme.md#dateibaum)). Mit `outline: true` ergibt die Einrückung den Baum, ohne Pfeile, wie beim [Baum](Darstellungen/Diagramme.md#baum). Mit `lanes: true` werden die Gruppen der obersten Ebene zu Bahnen, wie bei der [Swimlane](Darstellungen/Diagramme.md#swimlane). Mit `numbered:` wird eine Zahl am Anfang einer Pfeil-Beschriftung zum Schritt im Kreis, und der Editor schlägt beim Verbinden die nächste Nummer vor, wie bei der [Domain Story](Darstellungen/Fachlichkeit.md#domain-storytelling). Mit `transitions: true` ist eine Pfeil-Beschriftung ein Übergang `Ereignis [Bedingung] / Aktion`, und jeder Teil bekommt seine eigene Schrift, wie im [Zustandsautomaten](Darstellungen/Diagramme.md#zustandsautomat). Eine Art mit `rank: first` steht immer am Anfang des Ablaufs, eine mit `rank: last` am Ende, so wie Start und Ende im [Ablauf](Darstellungen/Diagramme.md#ablauf). Im Baum steht eine Art mit `rank: side` neben der Linie unter ihrem Vorgänger, wie die Stabsstelle im [Organigramm](Darstellungen/Diagramme.md#organigramm).

## Eine Variante mit eigenem Namen

Einige Darstellungen haben eingebautes Verhalten, das sich nicht beschreiben lässt: Zeitachse, Sequenzdiagramm, Matrix, Board, Spalten und ein paar mehr. Von ihnen leitest du mit `extends` eine Variante ab. Das Verhalten bleibt gleich, Titel, Beispiel und Aussehen sind deine.

Zum Beispiel eine Matrix für Prioritäten unter eigenem Namen, als `components/planung/priority-matrix.plugin.yaml`:

```yaml
extends: matrix          # das Verhalten der 2×2-Matrix
name: priority-matrix    # neuer Tag <priority-matrix>; ohne name wird <matrix> selbst angepasst
title: Prioritäten
icon: ⭐
description: Vorhaben nach Aufwand und Nutzen
css: |
  .q0 { fill: color-mix(in srgb, var(--doc-success) 14%, var(--doc-bg)); }
template: |
  <priority-matrix x="Aufwand" y="Nutzen" quadrants="Quick Wins, Große Projekte, Lückenfüller, Zeitfresser">
    Größenberater: 3, 8
  </priority-matrix>
```

Erlaubt sind hier nur `extends`, `name`, `title`, `icon`, `description`, `useWhen`, `css` und `template`. Eigenes CSS wird nach dem eingebauten angehängt und überschreibt es. Welche Klassen es gibt, steht als Kommentar am Ende der Datei, die **✎ Typ anpassen** öffnet.
