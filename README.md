# SuperDoc

**Doku, die dein KI-Agent schreibt, prüft und aktuell hält.**

SuperDoc ist ein Format und ein Werkzeug für technische Doku im Git-Repo: Markdown mit Diagrammen als kurzer Text, einheitlich gestaltet durch ein gemeinsames Theme. Agenten wie Claude Code, Codex oder Cursor schreiben die Doku im selben MR wie den Code. SuperDoc gibt ihnen dabei Rückmeldung: `check` findet Fehler mit Zeile und Vorschlag, `render` zeigt das Diagramm als Bild mit Layout-Befunden, `drift` meldet Seiten, deren Code sich geändert hat. Menschen lesen, prüfen und korrigieren im Editor oder im MR-Review.

Agenten können alles zeichnen. SuperDoc sorgt dafür, dass es richtig ist und einheitlich aussieht.

```markdown
<!-- Retoure.md -->
## Retouren-Kontext

![Retouren-Kontext](Retoure/kontext.viz)

Die Gutschrift läuft asynchron, siehe [Gutschrift](Retoure/Gutschrift.md).
```

Die Datei `Retoure/kontext.viz` enthält zum Beispiel ein C4-Diagramm in Kurzschreibweise und, wenn gewünscht, frei gestaltetes HTML daneben. Der Ordner `Retoure/` gehört zur Seite `Retoure.md`. In der App erscheinen beide als **ein** Eintrag, der Seite und Ordner zugleich ist.

## Für Agenten

| Weg | Für wen |
|---|---|
| `AGENTS.md` aus `superdoc init` | jeden Agenten mit Dateizugriff (Codex, Cursor, Copilot, Claude) |
| Claude-Code-Plugin | Claude Code: Anleitung, Prüfung nach jeder Änderung, Befehle wie `/superdoc:aktualisieren` |
| MCP-Server `superdoc mcp` | jeden MCP-Client, auch ohne Dateizugriff (Claude Desktop): suchen, lesen, ändern mit Prüfung, Diagramme als Bild |

## Loslegen

Installieren, einrichten und die Befehle für Pipeline und KI-Agenten: [app/README.md](app/README.md). Bauen und Mitarbeiten: [app/CONTRIBUTING.md](app/CONTRIBUTING.md). Claude-Code-Plugin: [plugin/README.md](plugin/README.md).

## Planungsdokumente

| Dokument | Inhalt |
|---|---|
| [Vision](docs/01-vision.md) | Problem, Ziel, Nicht-Ziele, Zielgruppen |
| [Dateiformat](docs/02-dateiformat.md) | ein Format, vier Stufen, Einbettung inline oder als Datei |
| [Komponenten als Plugins](docs/03-komponenten.md) | Plugin = Parser + Renderer + Editor + Serializer, gemeinsame Bausteine, keine fremden Diagramm-Bibliotheken |
| [Theme](docs/04-theme.md) | Firmen-Aussehen über CSS-Variablen |
| [Architektur](docs/05-architektur.md) | Rendering-Pipeline, Vertrauen pro Ordner, Editor, statischer Build |
| [Roadmap](docs/06-roadmap.md) | Meilensteine und offene Entscheidungen |
| [Dokumentstruktur](docs/07-dokumentstruktur.md) | jede Seite ist auch ein Ordner: `X.md` + `X/` werden in der App verschmolzen |
| [Visueller Editor](docs/08-visueller-editor.md) | alles auch per Oberfläche bearbeiten, Editor pro Komponente, gespeicherte Positionen, `<board>` |
| [HTML-Editor](docs/09-html-editor.md) | CodePen-artiger HTML-Editor als Grundlage, verschachtelte Editoren, eigenes HTML in Diagrammen über `<part>` |
| [Proof of Concept](docs/10-poc.md) | Umfang, Entscheidungen, Vereinfachungen und Abnahme des lokalen POC |
| [Zeitachse](docs/11-zeitachse.md) | Roadmaps als normale Seite: allgemeiner Typ `<timeline>` statt eigenem Roadmap-Werkzeug |
| [Tastatur und Maus](docs/12-tastatur.md) | jede Aktion ein Befehl, Palette, Kürzel-Übersicht, komplett ohne Maus bedienbar |
| [Produktrichtung](docs/13-produktrichtung.md) | drei Phasen: lokal → Server mit Git → eigenes Cloud-Produkt, gemeinsamer Kern, Speicher-Schnittstelle |
| [SuperDoc Cloud](docs/14-cloud.md) | Phase 3: Obsidian in der Cloud, Personal und Shared Spaces, Live-Bearbeitung, Kommentare, KI und Thoughts |
| [SuperDoc Server](docs/16-server.md) | Phase 2: Veröffentlichen per Pipeline, Suche über alle Repos, eigenes Rechtesystem mit API, verschachtelte Spaces |
| [Roadmap Phase 1 und 2](docs/15-roadmap-phase-1-2.md) | Etappen E0–E5 mit Toren: Produkt, Webseite, Community, Vertrieb, Preise, Recht, Support |
| [Werkzeuge für KI-Agenten](docs/17-ki-werkzeuge.md) | `superdoc check`, `superdoc render`, erzeugte `AGENTS.md`, Claude-Code-Plugin: Rückmeldung statt Raten |
| [KI-Connector](docs/18-ki-connector.md) | lokale Version ohne eigene KI: eigene KI anbinden, gezielte Werkzeuge, Modi Prüfen und Auto |
| [Vim-Modus](docs/19-vim-modus.md) | standardmäßig aus, Neovim-artig mit Systemzwischenablage, `Strg+C`/`Strg+V` funktionieren weiter |
| [Lücken zum Wiki](docs/20-wiki-luecken.md) | Volltextsuche, Bilder und Anhänge, PDF, Codeblöcke, kaputte Links – jeweils einen Schritt weiter als das Wiki |
| [Neue Diagrammtypen](docs/21-neue-diagrammtypen.md) | Alle umgesetzt: ER, C4-Komponente, Deployment, Messaging, Context Map, Zustandsautomat, Mindmap, Story Map, Journey, Matrix, Entscheidungstabelle, Swimlane |
| [SuperDoc für KI-Entwickler](docs/22-ki-entwickler.md) | Doku passend zum Code (Symbole, `drift`), Diagramme aus Schema und OpenAPI, optischer Vergleich im MR, `llms.txt`, Werkzeuge für die Pipeline |
| [Entscheidungen (ADRs)](docs/23-entscheidungen.md) | Umgesetzt: kein ADR-Werkzeug, sondern Seitenvorlagen, `<page-list>`, Eigenschaften-Leiste und Rückverweise; Entscheidungen melden sich über `drift`, wenn der Code abweicht |
| [Internationalisierung](docs/24-internationalisierung.md) | Deutsch und Englisch: sprachneutrales Format mit deutschen Aliassen, Doku-Sprache getrennt von der Oberflächensprache, eigene Funktion `t()` im Kern, Test gegen feste Texte |
| [Infrastruktur](docs/25-infrastruktur.md) | Domain, E-Mail mit eigener Domain, Webseite auf kostenlosem Hosting, Doku, Auslieferung, Vertrieb, Support und eigener Betrieb, nach Etappen geordnet |
| [Mermaid](docs/27-mermaid.md) | kein `mermaid.js`, sondern Mermaid lesen und übersetzen: Anzeige im Theme, Warnung in `superdoc check`, `superdoc convert`; `flowchart` → `flow` umgesetzt |
| [Chancen durch den KI-Hype](docs/26-ki-chancen.md) | Positionierung als Doku, die Agenten schreiben und aktuell halten, Mermaid als eigentlicher Gegner, Vorab-Version in E1, MCP-Server (umgesetzt), Doku als Kontext für Agenten |

## Leitsätze

1. **Ein Format für alles.** Markdown, Komponenten-Tags und HTML lassen sich beliebig mischen.
2. **Inhalt statt Darstellung.** In der Doku steht, *was* gilt. *Wie* es aussieht, legen Komponenten und Theme fest.
3. **Nach oben offen.** Wer mehr will, kann jederzeit eigenes HTML, CSS und JavaScript schreiben.
4. **Einheitlich durch Wiederverwendung.** Ein neuer Diagrammtyp wird einmal als Komponente gebaut und sieht danach überall gleich aus.
5. **Normale Dateien.** Die Ablage funktioniert auch in Obsidian, VS Code und GitLab ohne Umwege.
6. **Text ist die Quelle.** Die Oberfläche ist nur eine zweite Ansicht und schreibt minimale Änderungen in den Text.
7. **Lesbar ohne Werkzeug.** Auch als Rohtext in GitLab oder im Terminal bleibt die Doku verständlich.
8. **Rückmeldung statt Raten.** Wer schreibt, Mensch oder Agent, erfährt sofort, ob es stimmt und wie es aussieht.

## Lizenz

Apache License 2.0, siehe [LICENSE](LICENSE) und [NOTICE](NOTICE). Das gilt für lokalen Editor, Kommandozeile, Format, Renderer, Claude-Code-Plugin und CI-Vorlagen. Server und Cloud sind eigene, geschlossene Produkte.
