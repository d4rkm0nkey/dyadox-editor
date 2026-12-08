---
order: [Warum-Dyadox, Anpassen, Bearbeiten, Befehl, Darstellungen, Einstieg, Entscheidungen, KI, Schreiben, Seiten, Tastatur]
---

# Dyadox-Handbuch

Willkommen! Dieses Handbuch ist selbst eine Dyadox-Doku. Alles, was hier beschrieben wird, kannst du direkt auf der Seite ausprobieren. Ändere ruhig alles: Es ist deine eigene Kopie.

<flow>
  Du in Dyadox [start] -> Ordner mit Textdateien: schreiben
  KI-Agent -> Ordner mit Textdateien: mitschreiben
  Ordner mit Textdateien -> dyadox check: prüfen
  Ordner mit Textdateien -> dyadox build: bauen
  dyadox build -> Website [ende]
</flow>

Dieses Diagramm sind fünf Zeilen Text. Fahr mit der Maus darüber und klick auf **✎ Bearbeiten**: Oben siehst du das Bild, unten die Zeilen. Ändere eine davon und schau zu, wie sich das Bild mitändert.

## Dein erstes Diagramm

1. Geh in eine leere Zeile, hier oder auf einer neuen Seite (**＋** über dem Dateibaum).
2. Tipp `/ablauf` und drück <kbd>Enter</kbd>. Dyadox fügt einen Ablauf mit Beispielzeilen ein.
3. Fahr mit der Maus über den Ablauf, klick auf **✎ Bearbeiten** und ersetz im Quelltext unten die Beispielzeilen durch eigene, zum Beispiel `Idee -> Entwurf`. Das Bild darüber zeichnet beim Tippen mit.
4. Über die Brotkrumen oben kommst du zurück auf die Seite. Gespeichert ist schon alles. Weitere Diagrammtypen stehen unter [Darstellungen](Darstellungen.md).

## Was ist Dyadox?

Dyadox ist ein Markdown-Editor, in dessen Seiten sich Diagramme, Kennzahlen und eigenes HTML einbetten lassen. In der Seite steht nur der **Inhalt**. Wie etwas **aussieht**, legen wiederverwendbare Diagrammtypen und ein gemeinsames Theme fest.

<card title="Die wichtigste Regel" tone="info">
Alles liegt als **normale Textdatei** in einem Ordner. Du kannst die Doku mit Git versionieren und in VS Code, Obsidian oder GitLab lesen. Dyadox ist nur eine bequemere Ansicht darauf.
</card>

## Der Weg durchs Handbuch

| Seite | Darin lernst du … |
|---|---|
| [Warum Dyadox](Warum-Dyadox.md) | die Idee dahinter, was Dyadox für KI-Entwickler bringt und wie es sich einordnet |
| [Einstieg](Einstieg.md) | die Oberfläche in 5 Minuten: lesen, schreiben, speichern |
| [Seiten](Seiten.md) | Seiten anlegen, verschieben und verlinken; warum jede Seite auch ein Ordner ist |
| [Schreiben](Schreiben.md) | Markdown, Werkzeugleiste, Slash-Menü, Tabellen, Aufgaben |
| [Darstellungen](Darstellungen.md) | alle Diagrammtypen und die gemeinsame Kurzschreibweise |
| [Bearbeiten](Bearbeiten.md) | Diagramme mit der Maus bearbeiten: verschieben, verbinden, umbenennen |
| [Entscheidungen](Entscheidungen.md) | Architekturentscheidungen (ADRs), Seitenvorlagen, Übersichten, die sich selbst pflegen, und Rückverweise |
| [Anpassen](Anpassen.md) | eigene Diagrammtypen und das Firmen-Theme |
| [Tastatur](Tastatur.md) | Suche, Befehlspalette, Sprungmodus, Vim-Modus |
| [KI](KI.md) | eine eigene KI anbinden, die in der Doku sucht und schreibt |
| [Befehl](Befehl.md) | der Befehl `dyadox`, Einstellungen, Export |

<card title="Auf dem Mac" tone="info">
Dieses Handbuch schreibt die Kürzel für Windows und Linux. Auf dem Mac gilt: <kbd>Strg</kbd> → <kbd>⌘</kbd>, <kbd>Alt</kbd> → <kbd>⌥</kbd>, <kbd>Umschalt</kbd> → <kbd>⇧</kbd>. Die Kürzel-Übersicht in der App (<kbd>?</kbd>) zeigt sie immer passend zu deinem Rechner.
</card>

## Drei Dinge zum Ausprobieren

- [ ] Klick in diesen Text und schreib einen Satz dazu. Gespeichert wird automatisch.
- [ ] Klick oben rechts auf **Text**. So steht die Seite als reiner Markdown-Text da, auch das Diagramm. **Bearbeiten** führt zurück.
- [ ] Drück <kbd>Strg</kbd>+<kbd>K</kbd> und tipp „zeit“. So findest du jede Seite und jede Darstellung.

> Du hast etwas kaputt gemacht? Kein Problem: `dyadox handbuch ~/Handbuch-Neu` legt eine frische Kopie an.
