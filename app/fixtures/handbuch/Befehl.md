# Befehl

## `superdoc` im Terminal

SuperDoc öffnest du wie VS Code mit `code .`:

```bash
cd mein-service && superdoc   # öffnet docs/ im Git-Root, sonst den aktuellen Ordner
superdoc ../andere-doku       # anderer Ordner, eigenes Fenster
superdoc -n                   # neues Fenster, auch wenn das Projekt schon offen ist
superdoc handbuch             # dieses Handbuch (legt ~/SuperDoc-Handbuch an)
superdoc status               # läuft SuperDoc?
superdoc stop                 # Hintergrundprozess beenden
superdoc --help               # alle Optionen
```

Der erste Aufruf startet einen Hintergrundprozess auf `127.0.0.1:5180`. Er ist nur von deinem Rechner aus erreichbar. Das Fenster ist Chrome, Edge oder Chromium im App-Modus, sonst dein Standardbrowser. Ohne offenes Fenster beendet sich der Prozess nach einer Minute.

| Umgebungsvariable | Wirkung |
|---|---|
| `SUPERDOC_PORT` | anderer Port, falls 5180 belegt ist |
| `SUPERDOC_BROWSER` | bestimmter Browser für das App-Fenster |

## Eine eigene Doku anfangen

Jeder Ordner ist eine Doku. Leg einen an, schreib eine `README.md` hinein und ruf `superdoc` darin auf. Für ein Git-Projekt nimm einen Ordner `docs/` im Repository: Dann findet `superdoc` ihn von jedem Unterordner aus.

Für ein bestehendes Repo richtet `superdoc init` alles ein: Startseite, Diagrammtypen, die Vorlage für Entscheidungen, `theme.css` und `AGENTS.md`.

## Seiten aus Vorlagen

```bash
superdoc new entscheidung "Pulsar statt Kafka"     # legt Entscheidungen/0006-pulsar-statt-kafka.md an
superdoc new besprechung "Planung Q1" --folder Team/Besprechungen
superdoc new entscheidung "Neue Suche" --supersedes Entscheidungen/0005-suche-mit-opensearch.md
superdoc adr import doc/adr                        # ADRs von adr-tools übernehmen (Vorschau, --write schreibt)
```

Der Befehl gibt den Pfad der neuen Seite aus, mit `--json` auch die Nummer. Mehr dazu unter [Entscheidungen und Vorlagen](Entscheidungen.md).

## Einstellungen

Alle Einstellungen stehen in einem Dialog: über das Zahnrad oben rechts oder mit <kbd>Strg</kbd> + <kbd>,</kbd>. Dort wählst du unter anderem das Farbschema (wie das System, hell oder dunkel), die Sprache, die Ansicht und Breite der Seiten, Zeilennummern (auch relativ wie `relativenumber` in Vim), die Tastenkürzel-Vorlage und den Vim-Modus. Änderungen gelten sofort. Jede einzelne Einstellung gibt es auch als Befehl in der Befehlspalette, zum Beispiel „Farbschema: dunkel“.

Alles liegt als Datei vor und lässt sich auch von Hand bearbeiten:

| Datei | Inhalt |
|---|---|
| `~/.config/superdoc/settings.json` | Einstellungen aus dem Dialog; nur was vom Standard abweicht |
| `~/.config/superdoc/keybindings.json` | eigene Tastenkürzel |
| `~/.config/superdoc/ai.json` | Verbindung zur eigenen KI (nur für dich lesbar) |
| `~/.local/state/superdoc/` | was sich SuperDoc merkt, z. B. zuletzt geöffnete Seiten; dazu `daemon.log` |

## Feedback

Das ist ein Proof of Concept. Was hakt, was fehlt, was gefällt? Schreib es einfach auf eine neue Seite in diesem Handbuch und schick sie zurück.
