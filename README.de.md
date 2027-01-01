<p align="center"><img src="brand/dyadox-logo.svg" alt="Dyadox" width="420"></p>

# Dyadox

*[English version](README.md)*

**Technische Doku im Git-Repo, die stimmt und einheitlich aussieht, egal ob du sie selbst schreibst oder dein KI-Agent.**

Dyadox ist ein Format und ein Werkzeug für technische Doku neben dem Code: Markdown mit Diagrammen als kurzer Text, einheitlich gestaltet durch ein gemeinsames Theme. Die Doku besteht aus normalen Dateien, wird im selben MR wie der Code geändert und bleibt auch als Rohtext in GitLab, GitHub oder im Terminal lesbar.

Dyadox braucht keine KI. Alles, was ein Agent tun kann, kannst du auch selbst tun, im Editor oder in der Kommandozeile. Wer mit Agenten arbeitet, bekommt dieselben Werkzeuge in einer Form, die Agenten verstehen.

```markdown
<!-- Ausleihe.md -->
## Ausleih-Kontext

![Ausleih-Kontext](Ausleihe/kontext.viz)

Die Mahnung läuft asynchron, siehe [Mahnwesen](Ausleihe/Mahnwesen.md).
```

Die Datei `Ausleihe/kontext.viz` enthält zum Beispiel ein C4-Diagramm in Kurzschreibweise und, wenn gewünscht, frei gestaltetes HTML daneben. Der Ordner `Ausleihe/` gehört zur Seite `Ausleihe.md`. In der App erscheinen beide als **ein** Eintrag, der Seite und Ordner zugleich ist.

## Was Dyadox für dich prüft

Diese Befehle sind für Menschen, Pipelines und Agenten gleich:

| Befehl | Was er tut |
|---|---|
| `dyadox check` | findet kaputte Links, unbekannte Komponenten, falsche Attribute und Fehler in der Kurzschreibweise, mit Zeile und Vorschlag; weist auf Seiten hin, die Code nur im Text nennen und deshalb für `drift` unsichtbar sind |
| `dyadox render` | zeigt Seite oder Diagramm als Bild und meldet Überlappungen, abgeschnittene Teile und zu schwachen Kontrast |
| `dyadox diff` | zeigt Diagramme vorher und nachher, als Liste und Bilder für den MR; Neues, Geändertes und Entferntes farbig markiert |
| `dyadox drift` | meldet Seiten, deren Code sich geändert hat, ohne dass die Seite angepasst wurde; mit `--all` auch, was in früheren MRs übersehen wurde |
| `dyadox build` | baut eine statische Seite mit Navigation |
| `dyadox publish` | prüft die Doku und schickt sie an einen Dyadox Hub, der sie als Repo-Space zeigt |

## Ohne KI

- **Editor:** Seiten und Diagramme im Text oder per Oberfläche bearbeiten. Die Oberfläche schreibt nur minimale Änderungen in den Text, der Diff im MR bleibt klein.
- **Tastatur:** Jede Aktion ist ein Befehl in der Palette, die App lässt sich komplett ohne Maus bedienen, auf Wunsch mit Vim-Modus.
- **Pipeline:** `dyadox check` läuft in GitLab CI oder GitHub Actions und liefert Berichte als Code Quality, SARIF oder JUnit.
- **Kein Datenabfluss:** Die lokale Version hat keine eingebaute KI und schickt nichts an fremde Dienste.

## Mit KI

| Weg | Für wen |
|---|---|
| `AGENTS.md` aus `dyadox init` | jeden Agenten mit Dateizugriff (Codex, Cursor, Copilot, Claude) |
| Claude-Code-Plugin | Claude Code: Anleitung, Prüfung nach jeder Änderung, Befehle wie `/dyadox:update` |
| MCP-Server `dyadox mcp` | jeden MCP-Client, auch ohne Dateizugriff (Claude Desktop): suchen, lesen, ändern mit Prüfung, Diagramme als Bild |

Der Agent schreibt die Doku im selben MR wie den Code und bekommt nach jeder Änderung die Befunde von `check` zurück. Menschen lesen, prüfen und korrigieren im Editor oder im MR-Review.

## Loslegen

Installieren, einrichten und alle Befehle: [app/README.de.md](app/README.de.md). Claude-Code-Plugin: [plugin/README.md](plugin/README.md) (englisch). Selbst bauen: [app/CONTRIBUTING.md](app/CONTRIBUTING.md).

Beispiel-Dokus zum Ausprobieren liegen auf Deutsch in [examples/de](examples/de) und auf Englisch in [examples/en](examples/en). `dyadox handbuch` legt außerdem ein Handbuch an, das jede Darstellungsart mit Beispiel zeigt.

## Fehler und Ideen

Etwas ist kaputt, unklar oder fehlt? [Schreib ein Issue](https://github.com/d4rkm0nkey/dyadox-editor/issues/new/choose). Pull Requests von außen nimmt Dyadox nicht an, siehe [CONTRIBUTING.md](CONTRIBUTING.md).

## Leitsätze

1. **Ein Format für alles.** Markdown, Komponenten-Tags und HTML lassen sich beliebig mischen.
2. **Inhalt statt Darstellung.** In der Doku steht, *was* gilt. *Wie* es aussieht, legen Komponenten und Theme fest.
3. **Nach oben offen.** Wer mehr will, kann jederzeit eigenes HTML, CSS und JavaScript schreiben.
4. **Einheitlich durch Wiederverwendung.** Ein neuer Diagrammtyp wird einmal als Komponente gebaut und sieht danach überall gleich aus.
5. **Normale Dateien.** Die Ablage funktioniert auch in Obsidian, VS Code und GitLab ohne Umwege.
6. **Text ist die Quelle.** Die Oberfläche ist nur eine zweite Ansicht und schreibt minimale Änderungen in den Text.
7. **Lesbar ohne Werkzeug.** Auch als Rohtext in GitLab oder im Terminal bleibt die Doku verständlich.
8. **Rückmeldung statt Raten.** Wer schreibt, Mensch oder Agent, erfährt sofort, ob es stimmt und wie es aussieht.
9. **KI ist eine Möglichkeit, keine Voraussetzung.** Jede Funktion ist ohne KI nutzbar.

## Lizenz

Apache License 2.0, siehe [LICENSE](LICENSE) und [NOTICE](NOTICE). Das gilt für lokalen Editor, Kommandozeile, Format, Renderer, Claude-Code-Plugin und CI-Vorlagen. Server und Cloud sind eigene, geschlossene Produkte.
