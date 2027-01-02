<p align="center"><img src="brand/dyadox-logo.svg" alt="Dyadox" width="420"></p>

# Dyadox

*[English version](README.md)*

**Technische Doku im Git-Repo, die stimmt und einheitlich aussieht, egal ob du sie selbst schreibst oder dein KI-Agent.**

Dyadox ist ein Format und ein Werkzeug für technische Doku neben dem Code: Markdown mit Diagrammen als kurzer Text, einheitlich gestaltet durch ein gemeinsames Theme. Die Doku besteht aus normalen Dateien und wird im selben MR wie der Code geändert.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/screenshots/returns-de-dark.png">
  <img src="brand/screenshots/returns-de.png" alt="Der Dyadox-Editor mit einer Seite über Retouren: links der Text, daneben der Ablauf als gezeichnetes Diagramm">
</picture>

Das Diagramm im Bild sind diese Zeilen in der Markdown-Datei:

```html
<flow direction="tb">
  Angemeldet [start] -> Etikett erstellt
  Etikett erstellt -> Eingegangen: Paket im Lager
  Eingegangen [frage] -> Gutschrift: Ware in Ordnung
  Eingegangen -> Klärung: beschädigt
  Klärung --> Gutschrift: Kulanz
  Gutschrift -> Erledigt [ende]
</flow>
```

Du änderst diese Zeilen oder arbeitest in der Zeichnung: Elemente hinzufügen, umbenennen und verbinden ändert dieselben Zeilen. Nur wohin du einen Kasten ziehst, steht neben der Seite in `layout.json`. Größere Diagramme bekommen eine eigene Datei und werden wie ein Bild eingebunden: `![Systemkontext](Architektur/systemkontext.viz)`. Der Ordner `Architektur/` gehört zur Seite `Architektur.md`, in der App erscheinen beide als **ein** Eintrag, der Seite und Ordner zugleich ist.

Dyadox braucht keine KI. Alles, was ein Agent tun kann, kannst du auch selbst tun, im Editor oder in der Kommandozeile. Wer mit Agenten arbeitet, bekommt dieselben Werkzeuge in einer Form, die Agenten verstehen.

## Stand

Dyadox ist jung: Die erste Version erschien am 31. Dezember 2026, und eine Person pflegt es.

- **Fest:** das Dateiformat. In [FORMAT.de.md](app/FORMAT.de.md) steht, was spätere Versionen nicht ändern dürfen, und ein Test prüft das bei jeder Änderung am Code.
- **Kann sich vor 1.0 noch ändern:** Befehle, Optionen, die Oberfläche und die Schnittstelle zum Einbetten des Editors.
- **Getestet unter Linux:** Nur dort laufen die automatischen Tests. Der Befehl `dyadox` ist auch für macOS und Windows geschrieben, wird dort aber nicht automatisch getestet. Die Desktop-App gibt es bisher nur für Linux.
- **Noch nicht erschienen:** Dyadox Hub, der Server für die Doku mehrerer Repos. Nur `dyadox publish` braucht ihn.

## Wie Dyadox entsteht

Dyadox wird mit KI gebaut. Claude schreibt den größten Teil des Codes, und das steht auch in den Commits (`Co-Authored-By`). Ich entscheide, was gebaut wird und wie es sich verhalten soll, und stehe für das ein, was erscheint.

So wird geprüft:

- **Von Hand:** Ich probiere das Ergebnis aus und teste die wichtigen Funktionen selbst.
- **Mit Szenarien:** Zusätzlich lasse ich Claude bestimmte Situationen durchspielen.
- **Automatisch:** Typprüfung, Lint und mehr als 130 Testdateien, viele davon in einem echten Browser. Sie laufen bei jedem Pull Request und auf `main`, und eine Version erscheint nur, wenn alle bestehen. Jeden Lauf siehst du unter [Actions](https://github.com/d4rkm0nkey/dyadox-editor/actions), selbst startest du sie mit `npm run test:all` in `app/`.

Stimmt trotzdem etwas nicht, [schreib bitte ein Issue](https://github.com/d4rkm0nkey/dyadox-editor/issues/new/choose).

## Auf GitHub und in anderen Werkzeugen

Die Doku ist Text, du kannst sie also in jedem Editor, im Terminal und im Diff lesen. **Die eigenen Diagrammtypen zeichnet nur Dyadox.** In der gerenderten Ansicht zieht GitHub die Zeilen eines solchen Diagramms zu einem Absatz zusammen, und eine eingebundene `.viz`-Datei erscheint als kaputtes Bild mit einem Link auf die Datei.

Für Seiten, die man dort liest, nimmst du Mermaid: Einen ` ```mermaid `-Block zeichnen GitHub, GitLab und Dyadox, in Dyadox in den Farben deines Themes. Beides darf auf derselben Seite stehen.

Wird deine Doku im Browser gelesen, bau sie mit `dyadox build` als Webseite; Vorlagen für GitHub und GitLab Pages liegen in [app/ci](app/ci). Für das Review erzeugt `dyadox diff` Bilder der geänderten Diagramme.

## Was Dyadox für dich prüft

Diese Befehle sind für Menschen, Pipelines und Agenten gleich:

| Befehl | Was er tut |
|---|---|
| `dyadox check` | findet kaputte Links, unbekannte Komponenten, falsche Attribute und Fehler in der Kurzschreibweise, mit Zeile und Vorschlag; weist auf Seiten hin, die Code nur im Text nennen und deshalb für `drift` unsichtbar sind |
| `dyadox render` | zeigt Seite oder Diagramm als Bild und meldet Überlappungen, abgeschnittene Teile und zu schwachen Kontrast |
| `dyadox diff` | zeigt Diagramme vorher und nachher, als Liste und Bilder für den MR; Neues, Geändertes und Entferntes farbig markiert |
| `dyadox drift` | meldet Seiten, deren Code sich geändert hat, ohne dass die Seite angepasst wurde; mit `--all` auch, was in früheren MRs übersehen wurde |
| `dyadox build` | baut eine statische Seite mit Navigation |
| `dyadox publish` | prüft die Doku und schickt sie an einen Dyadox Hub, der sie als Repo-Space zeigt (der Hub ist noch nicht erschienen) |

## Ohne KI

- **Editor:** Seiten und Diagramme im Text oder per Oberfläche bearbeiten. Die Oberfläche schreibt nur minimale Änderungen in den Text, der Diff im MR bleibt klein.
- **Tastatur:** Jede Aktion ist ein Befehl in der Palette, die App lässt sich komplett ohne Maus bedienen, auf Wunsch mit Vim-Modus.
- **Pipeline:** `dyadox check` läuft in GitLab CI oder GitHub Actions und liefert Berichte als Code Quality, SARIF oder JUnit.
- **Dyadox sendet von sich aus nichts:** kein Konto, keine Telemetrie, keine Suche nach Updates. Dyadox bringt keine eigene KI mit. Der Editor hat einen Bereich für einen KI-Assistenten, der untätig bleibt, bis du die Adresse eines Dienstes einträgst, lokal oder bei einem Anbieter. Dann gehen deine Fragen und die Seiten, die der Assistent liest, dorthin. Bindet eine Seite Bilder oder Webseiten von anderen Servern ein, werden sie von dort geladen.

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
5. **Normale Dateien.** Du kannst den Ordner mit jedem anderen Werkzeug öffnen, durchsuchen und ändern, etwa mit VS Code oder Obsidian.
6. **Text ist die Quelle.** Die Oberfläche ist nur eine zweite Ansicht und schreibt minimale Änderungen in den Text.
7. **Lesbar als Rohtext.** Im Editor, im Terminal und im Diff bleibt die Doku auch ohne Dyadox verständlich.
8. **Rückmeldung statt Raten.** Wer schreibt, Mensch oder Agent, erfährt sofort, ob es stimmt und wie es aussieht.
9. **KI ist eine Möglichkeit, keine Voraussetzung.** Jede Funktion ist ohne KI nutzbar.

## Lizenz

Apache License 2.0, siehe [LICENSE](LICENSE) und [NOTICE](NOTICE). Das gilt für lokalen Editor, Kommandozeile, Format, Renderer, Claude-Code-Plugin und CI-Vorlagen. Server und Cloud sind eigene, geschlossene Produkte.
