  # Darstellungen

Eine Darstellung ist ein Tag wie `<flow>` oder `<kpi>` mitten in der Seite. Zwischen die Tags schreibst du eine kurze Beschreibung, Dyadox zeichnet daraus das Bild.

<flow>
  Ich schreibe Text [start] -> Dyadox zeichnet
  Dyadox zeichnet -> Ich verschiebe mit der Maus: optional
  Ich verschiebe mit der Maus -> Text bleibt die Quelle [ende]
  Dyadox zeichnet -> Text bleibt die Quelle
</flow>

## Einfügen

- **＋ Diagramm** in der Werkzeugleiste (oder <kbd>Strg</kbd>+<kbd>Alt</kbd>+<kbd>D</kbd>) zeigt alle Typen mit Beschreibung, Vorschau und Spickzettel.
- Dort wählst du **In den Text** (die Darstellung steht direkt in der Seite) oder **Als eigene Datei** (sie landet als `.viz` im Ordner der Seite, siehe unten).
- Oder du tippst einfach `<` bzw. `/` und wählst aus den Vorschlägen.

## Alle Typen

| Typ | Tag | Wofür | Seite |
|---|---|---|---|
| C4-Kontext | `<c4-context>` | System und seine Umgebung | [Diagramme](Darstellungen/Diagramme.md) |
| C4-Container | `<c4-container>` | Dienste, Datenbanken, Topics eines Systems | [Diagramme](Darstellungen/Diagramme.md) |
| C4-Komponente | `<c4-component>` | Aufbau eines einzelnen Dienstes | [Diagramme](Darstellungen/Diagramme.md) |
| Deployment | `<deployment>` | wo was läuft: Umgebungen, Cluster, Server | [Diagramme](Darstellungen/Diagramme.md) |
| System Design | `<system-design>` | großes Bild: Clients, Gateway, Dienste, Caches, Queues | [Diagramme](Darstellungen/Diagramme.md) |
| Messaging | `<messaging>` | Events, Topics, wer veröffentlicht und abonniert | [Diagramme](Darstellungen/Diagramme.md) |
| Context Map | `<context-map>` | Bounded Contexts und ihre Beziehungen | [Diagramme](Darstellungen/Diagramme.md) |
| Klassendiagramm | `<classes>` | Datenmodell | [Diagramme](Darstellungen/Diagramme.md) |
| ER-Diagramm | `<erd>` | Tabellen, Spalten und Kardinalitäten | [Diagramme](Darstellungen/Diagramme.md) |
| Zustandsautomat | `<states>` | Statusmodelle mit Bedingungen und Aktionen | [Diagramme](Darstellungen/Diagramme.md) |
| Domain Story | `<domain-story>` | wer macht was womit, als nummerierte Sätze (Domain Storytelling) | [Fachlichkeit erkunden](Darstellungen/Fachlichkeit.md) |
| Eventstorming | `<eventstorming>` | Ereignisse, Befehle und Regeln einer Domäne | [Fachlichkeit erkunden](Darstellungen/Fachlichkeit.md) |
| Swimlane | `<swimlane>` | Ablauf über Rollen, Teams oder Systeme, je Beteiligtem eine Bahn | [Diagramme](Darstellungen/Diagramme.md) |
| Impact Map | `<impact-map>` | Ziel → Akteur → Wirkung → Lieferung | [Diagramme](Darstellungen/Diagramme.md) |
| Mindmap | `<mindmap>` | Thema in der Mitte, Gedanken darum | [Diagramme](Darstellungen/Diagramme.md) |
| Organigramm | `<org-chart>` | wer an wen berichtet, offene Stellen | [Diagramme](Darstellungen/Diagramme.md) |
| Baum | `<tree>` | Gliederung aus eingerücktem Text | [Diagramme](Darstellungen/Diagramme.md) |
| Dateibaum | `<file-tree>` | Ordner und Dateien eines Projekts | [Diagramme](Darstellungen/Diagramme.md) |
| User Story Map | `<story-map>` | Stories nach Schritt und Release | [Planung und Regeln](Darstellungen/Planung.md) |
| Kanban | `<kanban>` | Aufgaben nach Status, mit Zuständigen | [Planung und Regeln](Darstellungen/Planung.md) |
| Customer Journey | `<journey>` | Phasen, Schmerzpunkte, Stimmungskurve | [Planung und Regeln](Darstellungen/Planung.md) |
| 2×2-Matrix | `<matrix>` | Nutzen und Aufwand, vier Quadranten | [Planung und Regeln](Darstellungen/Planung.md) |
| Risikomatrix | `<risk-matrix>` | Wahrscheinlichkeit und Schaden | [Planung und Regeln](Darstellungen/Planung.md) |
| Entscheidungstabelle | `<decisions>` | Regeln, geprüft auf Lücken und Widersprüche | [Planung und Regeln](Darstellungen/Planung.md) |
| Ablauf | `<flow>` | Prozesse und Zustände | [Diagramme](Darstellungen/Diagramme.md) |
| Sequenzdiagramm | `<sequence>` | wer ruft wen in welcher Reihenfolge | [Sequenz](Darstellungen/Sequenz.md) |
| Git-Graph | `<git-graph>` | Branches, Commits, Merges und Releases | [Diagramme](Darstellungen/Diagramme.md#git-graph) |
| Zeitachse | `<timeline>` | Roadmaps und Meilensteine | [Zeitachse](Darstellungen/Zeitachse.md) |
| Gantt-Diagramm | `<gantt>` | Aufgaben über Tage und Wochen, mit Abhängigkeiten | [Zeitachse](Darstellungen/Zeitachse.md#gantt-diagramm) |
| Balkendiagramm | `<bars>` | Mengen vergleichen, Verläufe zeigen | [Zahlen](Darstellungen/Zahlen.md) |
| Pipeline | `<pipeline>` | Verarbeitungsketten mit Messwerten | [Zahlen](Darstellungen/Zahlen.md) |
| Kennzahl | `<kpi>` | eine wichtige Zahl | [Bausteine](Darstellungen/Bausteine.md) |
| Karte | `<card>` | Hinweise, Warnungen | [Bausteine](Darstellungen/Bausteine.md) |
| Spalten | `<columns>` | Dinge nebeneinander | [Bausteine](Darstellungen/Bausteine.md) |
| Board | `<board>` | frei positionierte Kacheln | [Bausteine](Darstellungen/Bausteine.md) |
| Seitenliste | `<page-list>` | Seiten eines Ordners mit Status, Datum …, pflegt sich selbst | [Entscheidungen](Entscheidungen.md#seitenliste) |
| eigenes HTML | `<div>`, `<style>`, `<script>` | alles andere | [Eigenes HTML](Darstellungen/Eigenes-HTML.md) |

Dazu kommen die Typen, die eine Doku selbst mitbringt, in diesem Handbuch zum Beispiel `<status>`.

<card title="Gefällt dir ein Typ nicht?" tone="info">
Alle Typen in dieser Tabelle sind Dateien in deinem Doku-Ordner, keiner ist fest eingebaut. Du kannst Farben, Arten und Pfeile ändern, Varianten ableiten und eigene Typen anlegen: im Auswahl-Dialog mit <b>✎ Typ anpassen</b> oder <b>Neuer Typ …</b>. Wie das geht, steht unter <a href="Anpassen.md">Anpassen</a>.
</card>

## Die gemeinsame Kurzschreibweise

Alle Diagramme mit Kästen und Pfeilen verstehen dieselbe Schreibweise:

| Schreibweise | Bedeutung |
|---|---|
| `A -> B` | Verbindung |
| `A -> B: Text` | Verbindung mit Beschriftung |
| `A --> B` | asynchron oder optional (gestrichelt) |
| `Name [tag]` | Art des Elements, z. B. `[person]`, `[extern]`, `[db]` |
| `Name: Text` | Beschreibung |
| `Gruppe:` + eingerückte Zeilen | Gruppe, z. B. eine Systemgrenze |
| `k1 = Name [tag]` und `$k1` | zwei Elemente mit gleichem Namen unterscheiden |
| `# Text` | Kommentar |

Beim Tippen helfen Vorschläge: nach `<` die Typen, im Tag die Attribute, im Diagramm die schon vorhandenen Namen, Pfeile und Arten in `[…]`. <kbd>Strg</kbd>+<kbd>Leertaste</kbd> öffnet sie jederzeit.

## Im Text oder als eigene Datei

Kleine Darstellungen stehen direkt im Text. Große, oder solche mit viel eigenem HTML, lagerst du in eine `.viz`-Datei im Ordner der Seite aus und bindest sie wie ein Bild ein:

```markdown
![Lagebild](Darstellungen/Bausteine/lagebild.viz)
```

So bleibt der Text der Seite kurz. Andere Werkzeuge zeichnen die Datei nicht: Auf GitHub siehst du ihren Titel als Link auf die Datei. Ein Beispiel dafür findest du auf [Bausteine](Darstellungen/Bausteine.md).

## Mermaid

Wird eine Seite auch auf GitHub oder GitLab gelesen, schreib das Diagramm als Mermaid-Block. Ihn zeichnen GitHub, GitLab und Dyadox, hier in den Farben deines Themes:

```mermaid
flowchart LR
  schreiben[Seite schreiben] --> push[Pushen]
  push --> github[GitHub zeichnet]
  push --> dyadox[Dyadox zeichnet]
```

Die Mermaid-Typen findest du am Ende der Liste unter **＋ Einfügen** oder nach `/`. Ein Mermaid-Diagramm änderst du als Text, die Zeichnung folgt beim Tippen, und die Stelle, die Mermaid nicht lesen kann, ist markiert. Bei einigen Typen macht der Knopf **In … umwandeln** ein Dyadox-Diagramm daraus. Das kann mehr: Elemente verschiebst und verbindest du mit der Maus, du spielst es Schritt für Schritt ab, und `dyadox check` prüft auch, was darin steht.

## Ansehen und exportieren

Wähl eine Darstellung an (Klick oder Cursor davor) und

- <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>Enter</kbd> öffnet sie im **Vollbild** (<kbd>0</kbd> einpassen, <kbd>1</kbd> Originalgröße),
- <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>S</kbd> **exportiert** sie als SVG, PNG oder JPG,
- <kbd>Leertaste</kbd> **spielt** eine Sequenz, einen Ablauf, einen Git-Graph oder eine Domain Story Schritt für Schritt ab: Jeder Druck zeigt den nächsten Schritt, nach dem letzten wieder alles. <kbd>Umschalt</kbd>+<kbd>Leertaste</kbd> geht zurück. Im Vollbild genauso.

Im Editor für Diagramme mit Kästen und Pfeilen zoomst du mit <kbd>Strg</kbd>+Mausrad oder zwei Fingern auf dem Trackpad (<kbd>0</kbd> einpassen, <kbd>1</kbd> Originalgröße) und verschiebst die Fläche mit gedrückter <kbd>Leertaste</kbd> oder der mittleren Maustaste. Die Zoomstufe bleibt für jedes Diagramm erhalten, bis du den Tab schließt. Ist das Diagramm größer als die Fläche, zeigt unten rechts eine kleine Übersichtskarte, wo du gerade bist; ein Klick oder Ziehen darin verschiebt die Ansicht.

Auf dem Handy oder Tablet geht das mit den Fingern: Antippen wählt aus, Ziehen verschiebt ein Element, vom blauen Punkt aus ziehst du eine Verbindung, und zweimal Tippen auf eine freie Stelle legt ein Element an. Mit einem Finger auf freier Fläche scrollst du, mit zwei zoomst du. Die Eigenschaften des gewählten Elements kommen auf schmalen Bildschirmen von unten, ✕ schließt sie. Der Quelltext ist dort anfangs zugeklappt.
