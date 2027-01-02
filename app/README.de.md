# dyadox Editor

*[English version](README.md)*

**Technische Doku im Git-Repo, die stimmt und einheitlich aussieht, egal ob du sie selbst schreibst oder dein KI-Agent.**

Technische Doku als Markdown, mit Diagrammen, die als kurzer Text im selben Dokument stehen. Im Text steht, *was* gilt. *Wie* es aussieht, legen Diagrammtypen und ein gemeinsames Theme fest. Alles sind normale Dateien im Repo, neben dem Code, und werden im selben MR geändert. Du schreibst und zeichnest im Editor, als Text oder mit der Maus, oder überlässt das Schreiben einem Agenten. In beiden Fällen sagt Dyadox, ob die Doku stimmt: Fehler mit Zeile und Vorschlag, Diagramme mit Layout-Befunden, Seiten, deren Code sich geändert hat.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/d4rkm0nkey/dyadox-editor/main/brand/screenshots/returns-de-dark.png">
  <img src="https://raw.githubusercontent.com/d4rkm0nkey/dyadox-editor/main/brand/screenshots/returns-de.png" alt="Der Dyadox-Editor mit einer Seite über Retouren: links der Text, daneben der Ablauf als gezeichnetes Diagramm">
</picture>

```markdown
## Ausleih-Kontext

<c4-context>
  Leserin [person]: leiht Bücher aus
  Ausleihportal: Verlängern und Vormerken
  Katalogservice: verwaltet Bestand und Fristen
  Leserin -> Ausleihportal: verlängert
  Ausleihportal --> Katalogservice: Frist verlängert
</c4-context>

Die Mahnung läuft asynchron, siehe [Mahnwesen](Ausleihe/Mahnwesen.md).
```

Im Editor, im Terminal und im Diff bleibt das lesbar. In Dyadox wird daraus ein gezeichnetes, bearbeitbares Diagramm. Andere Werkzeuge zeichnen es nicht: GitHub zieht die Zeilen in der gerenderten Ansicht zu einem Absatz zusammen. Für Seiten, die man dort liest, schreibst du stattdessen einen ` ```mermaid `-Block, den GitHub, GitLab und Dyadox zeichnen. Für Leser im Browser baut `dyadox build` eine Webseite.

Dyadox ist jung (erste Version am 31. Dezember 2026). Das Dateiformat ist fest, Befehle und Oberfläche können sich vor 1.0 noch ändern, und die automatischen Tests laufen nur unter Linux. Den größten Teil des Codes schreibt Claude. Mehr zum [Stand](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/README.de.md#stand) und dazu, [wie Dyadox entsteht und geprüft wird](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/README.de.md#wie-dyadox-entsteht).

## In 5 Minuten

Voraussetzung: Node.js ab 20 und ein Chrome, Edge oder Chromium. Der Browser dient als App-Fenster und zum Zeichnen von Bildern.

```bash
npm install -g dyadox

cd mein-service
dyadox init          # legt docs/ an: Startseite, Diagrammtypen, theme.css, AGENTS.md
dyadox               # öffnet docs/ in einem eigenen Fenster
```

**Zum Kennenlernen:** `dyadox handbuch` legt das Handbuch unter `~/Dyadox-Handbuch` an und öffnet es. Es zeigt jede Darstellungsart mit Beispiel und erklärt das Anpassen.

**Erstes Diagramm:** In der App **＋ Diagramm** wählen, einen Typ aussuchen, **Einfügen**. Dann die Kurzschreibweise ändern oder in der Vorschau Elemente ziehen, verbinden und beschriften. Gespeichert wird automatisch, in die Markdown-Datei.

**Prüfen:** `dyadox check` findet kaputte Links, unbekannte Komponenten, falsche Attribute und Fehler in der Kurzschreibweise, mit Zeile und Vorschlag.

**Mermaid:** Dyadox zeichnet ` ```mermaid `-Blöcke mit Mermaid selbst, alle Diagrammtypen, in den Farben deines Themes. Nimm sie für Seiten, die man auch auf GitHub oder GitLab liest, denn beide zeichnen Mermaid ebenfalls. Im Editor änderst du sie als Text mit Live-Vorschau. `dyadox check` meldet Blöcke, die Mermaid nicht lesen kann, und `dyadox convert --write` oder der Knopf im Editor macht aus einem Block ein Dyadox-Diagramm (`flowchart`, `sequenceDiagram`, `pie`, `xychart`, `gantt` und `gitGraph`), das du auch mit der Maus bearbeiten kannst.

## Befehle

```bash
dyadox [ordner]                    # Doku öffnen (Standard: docs/ im Git-Root, sonst der aktuelle Ordner)
dyadox handbuch                    # Handbuch anlegen und öffnen
dyadox init [ordner]               # Doku einrichten; --templates entscheidung,besprechung oder keine
dyadox status | dyadox stop      # Hintergrundprozess anzeigen / beenden

dyadox check [ordner|datei]        # prüfen; --json für Agenten, --changed nur Geändertes seit dem Ziel-Branch
dyadox check --format gitlab --output gl-code-quality-report.json   # auch: sarif, junit
dyadox check --fix                 # Status abgelöster Entscheidungen auf „abgelöst“ setzen
dyadox docs [--check]              # AGENTS.md aus den Diagrammtypen erzeugen bzw. prüfen

dyadox new <vorlage> "Titel"       # Seite aus templates/<vorlage>.md, z. B. dyadox new entscheidung "Pulsar statt Kafka"
dyadox new … --supersedes <seite>  # neue Entscheidung löst eine alte ab, deren Status wird gesetzt
dyadox adr import <ordner> [--write]  # ADRs von adr-tools: Status und Datum in den Seitenkopf übernehmen

dyadox render <datei> [--block n]  # Seite oder Diagramm als PNG, mit Befunden: Überlappung, abgeschnitten, zu breit, Kontrast
dyadox diff [ordner] [--base ref]  # Diagramme vorher/nachher seit dem Ziel-Branch, Liste und Bilder für den MR
dyadox drift [ordner] [--fix]      # Seiten, deren Code sich geändert hat, ohne dass die Seite angepasst wurde
dyadox drift [ordner] --all        # jede Seite mit ihrer eigenen letzten Änderung vergleichen: findet, was in früheren MRs übersehen wurde
dyadox build [ordner] --out public # statische Seite mit Navigation, dazu llms.txt und llms-full.txt
dyadox mcp [ordner] [--read-only] # MCP-Server für KI-Clients (stdio)
dyadox mcp --tools                # die Werkzeuge zum Lesen als JSON (der Hub bettet sie ein)
dyadox convert [ordner|datei] [--write]  # Mermaid-Blöcke in Dyadox-Diagramme umwandeln (flowchart → flow, sequenceDiagram → sequence, pie und xychart → bars, gantt → gantt, gitGraph → git-graph)
dyadox convert [ordner|datei] --to mermaid  # umgekehrt: Graph- und Sequenzdiagramme als Mermaid, was wegfällt, steht auf stderr
dyadox publish [ordner] --hub <url> --token <t>  # prüfen, packen und als Repo-Space an einen Dyadox Hub schicken (in der Pipeline; der Hub ist noch nicht erschienen)
```

`dyadox --help` zeigt alle Optionen. `npm run pack:cli` packt nur die Kommandozeile als `dist-cli/dyadox-cli.tgz` (ohne App und Abhängigkeiten, etwa 0,7 MB); ein Dyadox Hub liefert diese Datei unter `/ci/dyadox-cli.tgz` aus, damit Pipelines ohne Zugang zu npmjs.com `check` und `publish` ausführen können. Befehle, die die App, das Handbuch oder den Katalog der Diagrammtypen brauchen (Öffnen, `init`, `types`, `render`, `build`), gehen damit nicht. `render`, die Bilder von `diff` und das HTML von `build` brauchen einen Chromium-Browser. Findet Dyadox keinen, hilft `DYADOX_RENDER_BROWSER=/pfad/zum/browser` oder `npx playwright install chromium-headless-shell`.

## In der Pipeline

Vorlagen liegen im Paket unter `ci/` (`npm root -g` zeigt, wo):

| Vorlage | Was sie tut |
|---|---|
| `dyadox.gitlab-ci.yml` | per `include:` einbinden. Im MR: Befunde von `check` und `drift` als Code-Quality-Hinweise im Diff, Diagramm-Änderungen vorher/nachher als Artefakt oder Kommentar. Auf dem Standard-Branch: alles prüfen. |
| `dyadox.github-workflow.yml` | dasselbe für GitHub Actions, Befunde als SARIF |
| `dyadox-pages.gitlab-ci.yml`, `dyadox-pages.github-workflow.yml` | Doku als statische Seite auf GitLab oder GitHub Pages |
| `pre-commit` | Git-Hook: prüft vor jedem Commit, was sich geändert hat |

## Einbetten

`dist-embed/dyadox-embed.js` (im Paket, aus dem Repo mit `npm run build:embed`) zeigt Diagramme auf fremden Seiten, etwa in Backstage: `<dyadox-diagram src="x.viz"></dyadox-diagram>` oder die Kurzschreibweise in einem `<script type="text/plain">` im Element. Mit Schrittwiedergabe und Links, ohne Server. Details im Handbuch unter „Befehl“.

Den ganzen Editor in eine eigene Seite einbauen: `dist-lib/dyadox-editor.js` (aus dem Repo mit `npm run build:lib`) bietet `mountEditor(element, { backend, commands, search, frame, actions, assistant, onOpen, onMissing })`. Die Seite bringt ihr eigenes Backend mit, z. B. für einen Server, der die Doku in einer Datenbank hält: Dateien lesen und schreiben (mit Versionen, damit eine fremde Änderung zum Konflikt wird statt überschrieben zu werden), Ereignisse bei Änderungen von außen, Einstellungen und Tastenkürzel. Eigene Befehle erscheinen in der Befehlspalette, eigene Treffer (`search`) in der Suche. Eine Suche auf einem Server antwortet mit einem Promise; die Palette fragt dann erst nach einer kurzen Pause im Tippen und nimmt nur die Antwort auf die letzte Eingabe. Über `frame` setzt die Seite eigene Teile in den Rahmen: eine schmale Schiene links der Seitenleiste, einen Kopf an Stelle des Namens und einen Teil unter dem Dateibaum. `actions` (seit Schnittstelle 6) bringt eigene Einträge in das Menü „…“ der geöffneten Datei (`page`, mit `mark` bekommt der Knopf einen Punkt) und in den Dateibaum (`tree`, für einen oder mehrere ausgewählte Einträge); `setActions()` ändert sie später, `setPanel()` zeigt ein Element der Seite als Panel rechts. `deleteHint` ersetzt im Lösch-Dialog den Satz, dass es kein Zurück gibt, z. B. wenn der Server einen Papierkorb hat. `onOpen` meldet die geöffnete Datei, `onMissing` eine Adresse, unter der es keine Datei gibt (die Seite kann dann z. B. zum neuen Ort einer umbenannten Seite führen), `run()` am eingehängten Editor führt einen seiner Befehle aus. Mit `readOnly` (einem Grund als Text) öffnet der Editor nur zum Lesen: Seiten erscheinen in der Leseansicht, Befehle, die etwas ändern, fehlen, und eine Zeile über dem Inhalt nennt den Grund; `setReadOnly()` ändert das später, z. B. wenn die Lizenz während der Arbeit abläuft. `frameSources` nennt die Quellen, die `<web-panel>` zeigen darf, dieselben wie im `frame-src` der Seite. Bringt das Backend `live` mit (seit Schnittstelle 4), bearbeiten mehrere Personen offene Seiten gleichzeitig: Änderungen gehen als Schritte im Format von CodeMirror an einen Server, der ihre Reihenfolge festlegt, und kommen von dort zu allen anderen, ohne Speichern und ohne Konflikt (`src/core/live.ts` mit dem Protokoll). Rückgängig nimmt dann nur eigene Änderungen zurück, andere Personen erscheinen mit Namen, Cursor und ihrem Modus (Visuell oder Markdown, seit Schnittstelle 5), und ohne Verbindung warten die Änderungen im Browser („Nicht verbunden“). `writingDefault` legt fest, wie Personen schreiben, die noch nicht gewählt haben (seit Schnittstelle 5); die Frage „Wie möchtest du schreiben?“ stellt im eingebauten Editor die Seite: `askWriting` wird einmal aufgerufen, nach dem ersten Tippen (seit Schnittstelle 9). Mit `colorScheme` wendet die Seite das Farbschema selbst an, auch dort, wo der Editor nicht geladen ist (seit Schnittstelle 9). `single: { path, openFolder }` (seit Schnittstelle 10) öffnet nur eine Datei ohne ihren Ordner, z. B. eine vom Rechner: ohne Dateibaum und ohne alles, was weitere Dateien braucht. Wer doch ein Bild einfügt oder ein Element verschiebt, bekommt einen Hinweis; sein Knopf ruft `openFolder` auf, und die Seite hängt den Editor mit dem Ordner neu ein. Mit `scripts: 'never'` (seit Schnittstelle 10) laufen Skripte aus der Doku nie, und die Freigabe „Vertrauen“ wird nicht angeboten. Diagrammtypen liegen sonst im Ordner `components/`; eine einzelne Datei nutzt die mitgelieferten, mit `shippedTypes: true` auch ein Ordner, der keine eigenen hat. Was nicht gespeichert ist, geht nicht still verloren: Ein fehlgeschlagenes Speichern bleibt als „Nicht gespeichert“ stehen und wird erneut versucht, eine Änderung von außen ersetzt keinen eigenen Text. `save()` nennt vor dem Aushängen die Dateien, die sich nicht speichern ließen, `textOf()` liefert ihren Text, `onConflict` überlässt der Seite die Frage, welche Fassung gilt (alles seit Schnittstelle 10). `setReadOnly(grund, { label, run })` stellt einen Knopf neben den Grund, `setSaveNote()` ersetzt „Gespeichert“ durch einen eigenen Hinweis. `pending()` ist wahr vom ersten Tastendruck an, bis genau dieser Text gespeichert ist, auch bei Fehler, Sperre, Konflikt oder gelöschter Datei; eine eigene Liste ungespeicherter Dateien braucht die Seite nicht. Ohne `onConflict` bietet der Hinweis „Meine trotzdem speichern“ und „Andere Fassung laden“ an, das Laden lässt sich rückgängig machen. Liefert `readText` einen Fehler statt `null` („gibt es nicht“), bleibt die Datei mit dem Grund geschlossen, statt leer zu erscheinen. Mit `external: 'ask'` laden Web-Panels, Bilder und Player von anderen Servern erst nach einem Klick, Adressen in CSS entfallen, und `theme.css` darf nur die Variablen der Doku und das Aussehen eines Status setzen: sinnvoll für Dateien aus fremder Quelle, damit das Öffnen niemandem etwas meldet. `unmount({ discard: true })` verwirft, was nicht gespeichert ist; ein Speichern, das schon läuft, lässt sich nicht zurückrufen, sein Text kann also noch ankommen. Ein Backend ohne Versionen vergleicht der Editor vor jedem Speichern mit der gelesenen Datei und fragt bei einer fremden Änderung nach; was zwischen diesem Blick und dem Schreiben geändert wird, erkennt nur ein Backend mit Versionen. `assistant` (seit Schnittstelle 8) gibt dem KI-Assistenten das Modell der Seite: Die Seite nimmt Nachrichten und Werkzeuge entgegen und antwortet mit einem OpenAI-kompatiblen Ereignisstrom. Dazu kann sie Treffer und Seiten ihrer anderen Dokus liefern, die der Assistent dann unter `space:…` liest und verlinkt. Gespräch, Werkzeuge und Vorschläge bleiben im Editor (`src/ai/host.ts`). Ohne `assistant` gibt es den KI-Assistenten nur, wenn das Backend den Dienst dafür hat (`service('/api/ai/config')`). Die Schnittstelle steht in `src/lib.ts` und `src/core/backend.ts`, ihre Version in `EDITOR_API`. Der Editor selbst kennt keinen bestimmten Server.

## Mit KI-Agenten

- `dyadox init` legt eine `AGENTS.md` an: Regeln und alle Diagrammtypen mit Attributen und Beispiel. Codex, Cursor, Copilot und Claude lesen sie.
- Für Claude Code gibt es ein Plugin mit Anleitung, Prüfung nach jeder Änderung und Befehlen wie `/dyadox:update` (Doku an Code-Änderungen anpassen). Installation siehe `plugin/README.md` im Repo (englisch).
- Entscheidungen (ADRs): Vorlagen in `templates/`, `dyadox new` zum Anlegen, `<page-list>` als Übersicht, Status und „abgelöst durch“ oben auf der Seite. Das Handbuch zeigt es auf der Seite „Entscheidungen und Vorlagen“.
- Agenten prüfen ihre Arbeit selbst: `check --json` für Fehler, `render` für das Bild, `diff` für die Zusammenfassung, `drift` für Seiten, die zum geänderten Code gehören.

### MCP-Server

`dyadox mcp <ordner>` macht die Doku für jeden MCP-Client zugänglich, auch für solche ohne Dateizugriff wie Claude Desktop. Der Agent sucht und liest gezielt (`search_pages`, `get_outline`, `read_section`), ändert einzelne Stellen (`replace_text`, `replace_section`, `insert_text`, `create_page`) und bekommt nach jeder Änderung die Befunde von `check` zurück. `render` liefert Seite oder Diagramm als Bild mit Layout-Befunden, `get_component_docs` die Diagrammtypen der Doku. Mit `--read-only` nur lesen, prüfen und rendern. Änderungen landen direkt in den Dateien, eine offene App zeigt sie sofort.

Claude Code:

```bash
claude mcp add dyadox -- dyadox mcp /pfad/zur/doku
```

Claude Desktop und andere Clients (`claude_desktop_config.json` oder die Datei des Clients):

```json
{
  "mcpServers": {
    "dyadox": { "command": "dyadox", "args": ["mcp", "/pfad/zur/doku"] }
  }
}
```

Ohne Ordner nimmt der Server die Doku über dem Startordner. Clients starten Server oft im Home-Ordner, deshalb den Ordner besser immer angeben.

## Skripte und Vertrauen

Eine Doku darf eigenes HTML, CSS und JavaScript enthalten. JavaScript läuft aber erst, wenn du dem Ordner vertraust: Ein Skript in der App könnte Dateien lesen und ändern, und ein fremdes, frisch geklontes Repo soll das nicht unbemerkt tun. Ohne Freigabe zeigt Dyadox die Darstellung ohne Skript und einen Knopf **Skripte in diesem Ordner erlauben**. Die Freigabe steht in deinen Einstellungen, nicht in der Doku. Entziehen über die Befehlspalette (<kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>P</kbd>, „Ordner nicht mehr vertrauen“).

`dyadox render`, `diff` und `build` richten sich nach derselben Entscheidung und nennen die Seiten, deren Skripte nicht liefen. In einer Pipeline, in der es keine App gibt, erlaubt sie die Option `--allow-scripts`. Ein Skript kann dann jede Textdatei im Git-Repo lesen und irgendwohin schicken. Lass die Option deshalb weg, wo MRs von Fremden laufen.

## Bedienung in 2 Minuten

| Ich will … | So geht's |
|---|---|
| eine Seite schreiben | Seite links anklicken und tippen. Markdown-Zeichen sieht man nur in der Zeile mit dem Cursor. Gespeichert wird automatisch. |
| einen Link öffnen | Strg/⌘ + Klick |
| Text formatieren | Werkzeugleiste oben (Überschrift, Fett, Listen, Tabelle …) oder Text markieren → Menü erscheint. Kürzel: <kbd>Strg</kbd>+<kbd>B</kbd>/<kbd>I</kbd>/<kbd>K</kbd>, <kbd>Strg</kbd>+<kbd>1</kbd>–<kbd>3</kbd> Überschriften |
| ein Diagramm einfügen | **＋ Diagramm**: alle Typen mit Beschreibung, Vorschau und Spickzettel; dann **Einfügen** oder **Als eigene Datei** (landet in `Seite/name.viz`) |
| Diagramm-Code schreiben | Vorschläge kommen beim Tippen: nach `<` die Komponenten, im Tag die Attribute und Werte, im Diagramm Element-Namen, Pfeile und Tags in `[…]`. <kbd>Strg</kbd>+<kbd>Leertaste</kbd> öffnet sie jederzeit, <kbd>Tab</kbd> oder <kbd>Enter</kbd> übernimmt. |
| eine Darstellung bearbeiten | Maus über die Darstellung → **✎ Bearbeiten** |
| den Rohtext eines Blocks sehen | Maus über die Darstellung → **</> Quelltext** |
| im Diagramm ein Element anlegen | **＋ Element** oder Doppelklick auf eine freie Stelle, rechts benennen. In der Vorschau neben dem Code: **＋ Element** über dem Diagramm oder Doppelklick auf eine freie Stelle, dann Name und Beschreibung eingeben. In einer Gruppe landet es in der Gruppe; ist ein Element markiert, wird das neue damit verbunden. |
| ein Element umbenennen oder löschen | Doppelklick auf das Element: im Graph-Editor landet der Cursor rechts im Namensfeld, in der Vorschau neben dem Code öffnet sich ein Dialog (dort auch markieren und <kbd>Enter</kbd>). Löschen im Dialog oder mit <kbd>Entf</kbd>. |
| zwei Elemente verbinden | Element anklicken, den blauen Punkt auf ein anderes Element ziehen (auch in der Vorschau neben dem Code) |
| eine Verbindung beschriften oder löschen | Linie oder Beschriftung doppelt anklicken: im Graph-Editor landet der Cursor rechts im Feld, in der Vorschau neben dem Code öffnet sich ein Dialog (oder anklicken und <kbd>Enter</kbd>); löschen im Dialog oder mit <kbd>Entf</kbd>. Nach dem Verbinden fragt der Dialog gleich nach der Beschriftung. |
| ein Element verschieben | Ziehen, im Graph-Editor oder direkt in der Vorschau neben dem Code. Die Position wird gemerkt (📌), **Position lösen** gibt sie frei: im Graph-Editor, in der Vorschau im Dialog des Elements oder mit <kbd>P</kbd> (<kbd>Umschalt</kbd>+<kbd>P</kbd> löst alle). Linien weichen den anderen Kästen aus. |
| eigenes HTML in ein Element | **＋ HTML-Inhalt** im Graph-Editor |
| eine Ebene zurück | <kbd>Esc</kbd> oder Brotkrumen oben |
| mehrere Elemente markieren | Umschalt/Strg + Klick, Rahmen auf freier Fläche ziehen oder <kbd>Strg</kbd>+<kbd>A</kbd>. Ziehen, Pfeiltasten (mit Umschalt größere Schritte) und <kbd>Entf</kbd> wirken auf alle. |
| eine Seite als PDF speichern | <kbd>Strg</kbd>+<kbd>Alt</kbd>+<kbd>P</kbd> oder Drucker-Knopf oben; mit Unterseiten als ein Dokument mit Inhaltsverzeichnis. Im Baum: **⋯ → Als PDF …** |
| rückgängig / wiederholen | <kbd>Strg</kbd>+<kbd>Z</kbd> / <kbd>Strg</kbd>+<kbd>Y</kbd> oder ↶ ↷ oben rechts, gilt für alle Editoren und Dateien |
| Seite anlegen, umbenennen, löschen | **⋯** am Eintrag im Baum (oder Rechtsklick). Ordner und Links ziehen mit. |
| Seite verschieben | Eintrag im Baum auf eine andere Seite oder einen Ordner ziehen |
| neuen Diagrammtyp anlegen | **+ Diagrammtyp** unten im Baum (oder im Auswahl-Dialog **🧩 Neuer Typ**). Es öffnet sich die Werkstatt mit einer kommentierten Vorlage. |
| vorhandenen Typ anpassen | Auswahl-Dialog → Typ wählen → **✎ Typ anpassen**. Es entsteht eine Kopie in `components/`, die den mitgelieferten Typ ersetzt; Löschen stellt ihn wieder her. |

## Hintergrundprozess und Einstellungen

Der erste Aufruf von `dyadox` startet einen Hintergrundprozess auf `127.0.0.1:5180` (`DYADOX_PORT`), jeder weitere meldet nur das Projekt an. Er nimmt nur Anfragen von diesem Rechner an und verlangt eine Anmeldung, die nur der Befehl `dyadox` vergibt. Das Fenster ist Chrome, Edge oder Chromium im App-Modus (`DYADOX_BROWSER`), sonst der Standardbrowser. Ohne offenes Fenster beendet sich der Prozess nach einer Minute. Protokoll: `~/.local/state/dyadox/daemon.log`.

| Datei | Inhalt |
|---|---|
| `~/.config/dyadox/settings.json` | Einstellungen (Vim, Tastaturlayout, Ansicht, KI-Modus …), auch von Hand bearbeitbar |
| `~/.config/dyadox/keybindings.json` | eigene Tastenkürzel |
| `~/.config/dyadox/ai.json` | Verbindung zur eigenen KI (mit Schlüssel, nur für den Nutzer lesbar) |
| `~/.local/state/dyadox/state.json` | was sich die App projektübergreifend merkt |
| `~/.local/state/dyadox/projects/*.json` | was sich die App je Doku-Ordner merkt (aufgeklappte Ordner, zuletzt geöffnet, Vertrauen) |

## Fehler, Ideen und Lizenz

Etwas ist kaputt, unklar oder fehlt? [Schreib ein Issue](https://github.com/d4rkm0nkey/dyadox-editor/issues/new/choose). Pull Requests von außen nimmt Dyadox nicht an.

Das Dateiformat ist festgeschrieben, damit eine Doku mit jeder künftigen Version gleich aussieht: [FORMAT.de.md](FORMAT.de.md). Bauen, Testen und Aufbau des Codes: [CONTRIBUTING.md](CONTRIBUTING.md). Lizenz: Apache License 2.0, siehe `LICENSE` und `NOTICE`. Lizenztexte der mitgelieferten Software von Dritten: `THIRD-PARTY-LICENSES.txt` in jedem `dist*`-Ordner.
