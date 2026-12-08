# Entscheidungen und Vorlagen

Viele Teams halten Architekturentscheidungen als **ADRs** fest (Architecture Decision Records): eine kurze Seite je Entscheidung mit Kontext, Optionen, Entscheidung und Folgen. In Dyadox ist ein ADR eine ganz normale Seite. Vier allgemeine Bausteine machen die Arbeit damit bequem, und sie taugen genauso für Besprechungsnotizen, Runbooks oder Steckbriefe:

| Baustein | Wofür | Abschnitt |
|---|---|---|
| Seitenvorlagen | neue Seite mit fortlaufender Nummer, Datum und Gerüst | [Vorlagen](#vorlagen) |
| `<page-list>` | Übersicht über einen Ordner, die sich selbst pflegt | [Seitenliste](#seitenliste) |
| Eigenschaften-Leiste | Status, Datum und „löst ab“ sichtbar oben auf der Seite | [Seitenkopf](#seitenkopf-und-status) |
| Rückverweise | „Verlinkt von“ am Ende jeder Seite | [Rückverweise](#rückverweise) |

## Alle Entscheidungen

Diese Tabelle ist kein abgetippter Text. Sie entsteht aus den Seiten im Ordner `Entscheidungen/`, neueste zuerst:

<page-list from="Entscheidungen" columns="nummer, titel, status, date, deciders" sort="-nummer"></page-list>

Leg eine neue Entscheidung an (siehe [Vorlagen](#vorlagen)): Sie erscheint hier sofort.

## Vorlagen

Eine Vorlage ist eine Seite im Ordner `templates/` mit dem Schlüssel `template:` im Seitenkopf. Im Baum stehen Vorlagen unten im eigenen Bereich **Vorlagen**. Dieses Handbuch bringt drei mit: „Entscheidung (ADR)“, „ADR (Nygard, English)“ und „Besprechung“.

**Seite aus einer Vorlage anlegen**

- im Baum **⋯** an einer Seite oder einem Ordner → *Neue Seite aus Vorlage …*
- oder Befehlspalette (<kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>P</kbd>) → „Neue Seite aus Vorlage“
- oder im Terminal: `dyadox new entscheidung "Pulsar statt Kafka"`

Im Dialog wählst du Vorlage, Titel und Ordner. Darunter steht schon der Dateiname, z. B. `Entscheidungen/0006-pulsar-statt-kafka.md`. Bei Vorlagen mit Status kannst du gleich angeben, welche Entscheidung die neue **ablöst**. Deren Status wird dann auf „abgelöst“ gesetzt, im selben Rückgängig-Schritt.

**So sieht eine Vorlage aus** (gekürzt, ganz in `templates/entscheidung.md`):

```markdown
---
template:
  title: Entscheidung (ADR)
  description: Architekturentscheidung nach MADR, mit fortlaufender Nummer
  folder: Entscheidungen
  name: "{{nummer}}-{{titel|slug}}"
  digits: 4
status: vorgeschlagen
date: "{{datum}}"
deciders: ["{{autor}}"]
---
# {{nummer|zahl}}. {{titel}}

## Kontext und Problem
…
```

| Feld unter `template` | Bedeutung |
|---|---|
| `title`, `description` | Name und Beschreibung im Dialog und in `AGENTS.md` |
| `folder` | vorgeschlagener Zielordner; ohne Angabe der Eintrag, an dem du im Baum stehst |
| `name` | Muster für den Dateinamen ohne `.md` |
| `digits` | Stellen der Nummer, mit Nullen aufgefüllt (Standard 4) |

| Platzhalter | Wert |
|---|---|
| `{{titel}}` | der Titel aus dem Dialog |
| `{{nummer}}` | höchste Zahl am Anfang der Dateinamen im Zielordner plus 1 |
| `{{datum}}` | heute als `JJJJ-MM-TT` |
| `{{autor}}` | dein Name aus der Git-Konfiguration |
| Filter `\|slug`, `\|zahl`, `\|klein`, `\|gross` | für Dateinamen, ohne führende Nullen, klein, groß |

Der Schlüssel `template:` fällt beim Anlegen weg, alles andere wird übernommen. Eine eigene Vorlage legst du im Baum über **⋯** an **Vorlagen** → *Neue Vorlage* an.

## Seitenliste

`<page-list>` zeigt die Seiten eines Ordners mit Werten aus ihrem Seitenkopf. Das geht für jede Art von Seite, nicht nur für Entscheidungen.

**Nur, was gerade gilt**, als Liste:

<page-list from="Entscheidungen" where="status=angenommen" view="list" columns="titel, status, date"></page-list>

**Als Board** (Kanban), eine Spalte je Status:

<page-list from="Entscheidungen" view="board" columns="titel, date, deciders"></page-list>

So steht es im Text:

```html
<page-list from="Entscheidungen" columns="nummer, titel, status, date, deciders" sort="-nummer"></page-list>
<page-list from="Entscheidungen" where="status=angenommen" view="list" columns="titel, status, date"></page-list>
<page-list from="Entscheidungen" view="board" columns="titel, date, deciders"></page-list>
```

| Attribut | Bedeutung | Standard |
|---|---|---|
| `from` | Ordner, relativ zur Seite; mehrere mit Komma | der Ordner der eigenen Seite (`X.md` → `X/`) |
| `columns` | Schlüssel aus dem Seitenkopf oder `nummer`, `titel`, `pfad`, `links`; `date:Beschlossen` ändert die Überschrift | `titel` und Schlüssel, die die Hälfte der Seiten hat |
| `sort` | Spalte, mit `-` absteigend; mehrere mit Komma | Reihenfolge wie im Baum |
| `where` | `status=angenommen\|vorgeschlagen`, `status!=abgelöst`, `owner` (gesetzt), `!supersedes` (leer); mehrere mit Komma | alle Seiten |
| `group` | Gruppen nach einer Spalte | keine, bei `board` `status` |
| `view` | `table`, `list`, `cards` oder `board` (eine Spalte je Gruppe, nur Anzeige) | `table` |
| `depth` | wie viele Ebenen Unterordner dazugehören | `1` |
| `empty` | Text, wenn keine Seite passt | „Keine Seiten.“ |

Bearbeiten geht auch per Maus: **✎ Bearbeiten** an der Liste öffnet die Attribute als Formular.

## Seitenkopf und Status

Oben auf jeder Seite mit Seitenkopf steht eine schmale Leiste: Status als farbiges Abzeichen, Datum, Beteiligte, und Pfade auf andere Seiten als Links. Öffne [Entscheidung 4](Entscheidungen/0004-pulsar-statt-kafka.md) und [Entscheidung 2](Entscheidungen/0002-kafka-fuer-alle-ereignisse.md) und vergleiche:

- Entscheidung 4 hat `supersedes: [0002-kafka-fuer-alle-ereignisse.md]` im Seitenkopf. Die Leiste zeigt „Löst ab: 2. Kafka für alle Ereignisse“.
- Entscheidung 2 zeigt „Abgelöst durch: 4. Pulsar statt Kafka“, auch als Band über der Seite. Das steht nicht in ihrer Datei, Dyadox findet es über den Rückverweis. Eine abgelehnte Seite bekommt ebenso ein Band.
- Im Baum, in den Brotkrumen und in der Suche steht eine Seite mit Nummer im Dateinamen und Status als „2 · Kafka für alle Ereignisse“, davor ein Punkt im Aussehen ihres Status.
- Ist die Leiste eingeklappt, bleibt der Status sichtbar. Ein Klick auf das Abzeichen öffnet ein Menü zum Ändern des Status. Ein Klick daneben zeigt den Seitenkopf als Text.
- Aufgeklappt wird ein Klick auf einen anderen Wert zum Eingabefeld, beim Datum zum Datumsfeld. Listen wie die Entscheider stehen darin mit Komma getrennt. Enter oder ein Klick daneben speichert, Escape verwirft, ein leeres Feld entfernt den Eintrag. Geändert wird nur diese eine Zeile im Seitenkopf.

**Status** sind freie Wörter. Diese haben ein eingebautes Aussehen:

| Aussehen | Wörter |
|---|---|
| offen, gestrichelt | vorgeschlagen, entwurf, offen, proposed, draft |
| gilt, grün | angenommen, gilt, aktiv, accepted |
| abgelehnt, rot | abgelehnt, rejected |
| erledigt, orange | veraltet, abgelöst, deprecated, superseded |

Eigene Status bekommen ihr Aussehen in `theme.css` über die Klasse `.s-<wort>`, z. B. `.sd-status.s-wartet { background: var(--doc-warning-bg); }`. Mit `properties: false` im Seitenkopf blendest du die Leiste für eine Seite aus.

**Pfade im Seitenkopf sind Links.** Ein Wert, der auf `.md` endet, wird wie ein Link im Text behandelt: `dyadox check` meldet ihn, wenn die Seite fehlt, und beim Umbenennen oder Verschieben passt Dyadox ihn an.

## Rückverweise

Am Ende jeder Seite steht eingeklappt **Verlinkt von**: alle Seiten, die auf sie zeigen, mit der Überschrift, unter der der Link steht. Schau ans Ende von [Entscheidung 3](Entscheidungen/0003-postgres-je-service.md): Dort steht Entscheidung 5, die auf sie verweist.

Dieselbe Liste gibt es in der Befehlspalette unter „Verlinkt von …“, mit Sprung zur Seite. Die Spalte `links` in `<page-list>` zählt die Rückverweise.

## Prüfen und Pipeline

`dyadox check` kennt dazu diese Befunde:

| Code | Stufe | Befund |
|---|---|---|
| `supersedes-status` | Warnung | Seite wird abgelöst, ihr Status sagt das nicht. `dyadox check --fix` setzt ihn. |
| `number-duplicate` | Fehler | Zwei Seiten mit derselben Nummer in einem Ordner mit nummerierter Vorlage, z. B. aus zwei Branches |
| `template-placeholder` | Fehler | `{{titel}}` o. Ä. steht noch in einer Seite |
| `frontmatter-link` | Fehler | Pfad im Seitenkopf zeigt ins Leere |
| `page-list-from` | Fehler | `<page-list from="…">` zeigt auf einen Ordner, den es nicht gibt |
| `page-list-column` | Warnung | Spalte, die keine der Seiten hat, mit Vorschlag bei Tippfehlern |

**Entscheidungen melden sich, wenn der Code abweicht.** Steht im Seitenkopf `covers: src/Messaging/**`, meldet `dyadox drift` im MR: „src/Messaging/Client.cs hat sich geändert … gilt die Entscheidung noch?“ Für abgelöste und abgelehnte Entscheidungen meldet es nichts mehr.

## KI-Agenten

`dyadox docs` schreibt einen Abschnitt „Vorlagen“ in `AGENTS.md`. Darin steht, wie ein Agent neue Seiten mit `dyadox new` anlegt. Bei Vorlagen mit Status stehen dort auch die Regeln für Entscheidungen: bestehende lesen, angenommene nicht umschreiben, sondern ablösen, neue mit Status „vorgeschlagen“ anlegen. Im Claude-Code-Plugin legt `/dyadox:entscheidung <Thema>` eine Entscheidung mit Kontext aus Gespräch und Code an.

## ADRs aus adr-tools übernehmen

Repos mit ADRs von adr-tools haben keinen Seitenkopf, der Status steht im Text unter `## Status`. `<page-list>` liest ihn trotzdem: Status aus „## Status“ und Datum aus einer Zeile `Date: …`. Eine Übersicht funktioniert also sofort, ohne eine Datei anzufassen.

Wer den Seitenkopf trotzdem ergänzen will:

```text
dyadox adr import doc/adr            zeigt, was sich ändern würde
dyadox adr import doc/adr --write    schreibt Status, Datum und supersedes in den Seitenkopf
```

Der Text der ADRs bleibt dabei unverändert. Für neue ADRs im selben Stil gibt es die Vorlage „ADR (Nygard, English)“ (`dyadox init --templates adr-nygard`).
