# Befehl

## `dyadox` im Terminal

Dyadox öffnest du wie VS Code mit `code .`:

```bash
cd mein-service && dyadox   # öffnet docs/ im Git-Root, sonst den aktuellen Ordner
dyadox ../andere-doku       # anderer Ordner, eigenes Fenster
dyadox -n                   # neues Fenster, auch wenn das Projekt schon offen ist
dyadox handbuch             # dieses Handbuch (legt ~/Dyadox-Handbuch an)
dyadox status               # läuft Dyadox?
dyadox stop                 # Hintergrundprozess beenden
dyadox --help               # alle Optionen
```

Der erste Aufruf startet einen Hintergrundprozess auf `127.0.0.1:5180`. Er ist nur von deinem Rechner aus erreichbar. Das Fenster ist Chrome, Edge oder Chromium im App-Modus, sonst dein Standardbrowser. Ohne offenes Fenster beendet sich der Prozess nach einer Minute.

| Umgebungsvariable | Wirkung |
|---|---|
| `DYADOX_PORT` | anderer Port, falls 5180 belegt ist |
| `DYADOX_BROWSER` | bestimmter Browser für das App-Fenster |

## Eine eigene Doku anfangen

Jeder Ordner ist eine Doku. Leg einen an, schreib eine `README.md` hinein und ruf `dyadox` darin auf. Für ein Git-Projekt nimm einen Ordner `docs/` im Repository: Dann findet `dyadox` ihn von jedem Unterordner aus.

Für ein bestehendes Repo richtet `dyadox init` alles ein: Startseite, Diagrammtypen, die Vorlage für Entscheidungen, `theme.css` und `AGENTS.md`.

## Als Website veröffentlichen

`dyadox build --out public` baut aus der Doku eine statische Website mit Navigation. Neben jeder Seite liegt ihr Markdown unter derselben Adresse mit `.md`; oben auf der Seite verlinken „Markdown“ und „Als Markdown kopieren“ darauf, damit Leser eine Seite an einen Assistenten geben können. `llms.txt` listet alle Seiten für KI-Werkzeuge, `llms-full.txt` enthält sie in einer Datei. Mit `--no-html` entstehen nur Markdown und llms-Dateien, ohne Browser.

## Diagramme im Merge Request vergleichen

`dyadox diff` vergleicht die Diagramme mit dem Zielbranch und legt einen Bericht mit Bildern vorher und nachher an. Neue Elemente, Gruppen und Verbindungen sind grün markiert, geänderte gelb, entfernte im Vorher-Bild rot.

## Seiten aus Vorlagen

```bash
dyadox new entscheidung "Pulsar statt Kafka"     # legt Entscheidungen/0006-pulsar-statt-kafka.md an
dyadox new besprechung "Planung Q1" --folder Team/Besprechungen
dyadox new entscheidung "Neue Suche" --supersedes Entscheidungen/0005-suche-mit-opensearch.md
dyadox adr import doc/adr                        # ADRs von adr-tools übernehmen (Vorschau, --write schreibt)
```

Der Befehl gibt den Pfad der neuen Seite aus, mit `--json` auch die Nummer. Mehr dazu unter [Entscheidungen und Vorlagen](Entscheidungen.md).

## Einstellungen

Alle Einstellungen stehen in einem Dialog: über das Zahnrad oben rechts oder mit <kbd>Strg</kbd> + <kbd>,</kbd>. Dort wählst du unter anderem das Farbschema (wie das System, hell oder dunkel), die Sprache, die Standard-Ansicht für neue Fenster, die Breite der Seiten, Zeilennummern (auch relativ wie `relativenumber` in Vim), die Tastenkürzel-Vorlage und den Vim-Modus. Änderungen gelten sofort. Jede einzelne Einstellung gibt es auch als Befehl in der Befehlspalette, zum Beispiel „Farbschema: dunkel“.

Alles liegt als Datei vor und lässt sich auch von Hand bearbeiten:

| Datei | Inhalt |
|---|---|
| `~/.config/dyadox/settings.json` | Einstellungen aus dem Dialog; nur was vom Standard abweicht |
| `~/.config/dyadox/keybindings.json` | eigene Tastenkürzel |
| `~/.config/dyadox/ai.json` | Verbindung zur eigenen KI (nur für dich lesbar) |
| `~/.local/state/dyadox/` | was sich Dyadox merkt, z. B. zuletzt geöffnete Seiten; dazu `daemon.log` |

## Feedback

Das ist ein Proof of Concept. Was hakt, was fehlt, was gefällt? Schreib es einfach auf eine neue Seite in diesem Handbuch und schick sie zurück.
