# Schreiben

## Markdown, aber ohne Zeichensalat

Du schreibst ganz normales Markdown. Die Zeichen (`**`, `#`, `- [ ]`) siehst du nur in der Zeile, in der der Cursor steht. Überall sonst siehst du das Ergebnis: **fett**, *kursiv*, ~~durchgestrichen~~, `Code` und [Links](Einstieg.md).

## Formatieren

Drei Wege führen zum selben Ziel:

1. **Werkzeugleiste** oben im Editor.
2. **Text markieren**: Ein kleines Menü erscheint direkt am Text.
3. **Tastenkürzel**:

| Kürzel | Wirkung |
|---|---|
| <kbd>Strg</kbd>+<kbd>B</kbd> / <kbd>I</kbd> | fett / kursiv |
| <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>X</kbd> | durchgestrichen |
| <kbd>Strg</kbd>+<kbd>E</kbd> | Code (bei mehreren Zeilen als Block) |
| <kbd>Strg</kbd>+<kbd>1</kbd> … <kbd>3</kbd>, <kbd>Strg</kbd>+<kbd>0</kbd> | Überschrift 1–3, normaler Text |
| <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>8</kbd> / <kbd>7</kbd> / <kbd>9</kbd> | Aufzählung / nummeriert / Aufgaben |
| <kbd>Strg</kbd>+<kbd>Alt</kbd>+<kbd>K</kbd> | Link einfügen |
| <kbd>Strg</kbd>+<kbd>Alt</kbd>+<kbd>G</kbd> | Tabelle einfügen (G wie Gitter) |
| <kbd>Strg</kbd>+<kbd>Alt</kbd>+<kbd>D</kbd> | Diagramm einfügen |

## Das Slash-Menü

Tipp am **Zeilenanfang** einen Schrägstrich `/`. Es erscheint eine Liste mit allem, was du einfügen kannst: Überschriften, Listen, Tabellen, Code-Blöcke und alle Diagrammtypen. Weitertippen filtert:

- `/tab` → Tabelle
- `/c4` → C4-Diagramm
- `/zeit` → Zeitachse

<card title="Probier's aus" tone="erfolg">
Geh in die leere Zeile unter dieser Karte, tipp <code>/kenn</code> und drück <kbd>Enter</kbd>.
</card>



## Aufgaben

- [x] Aufgabenlisten sind normale Markdown-Listen
- [ ] Ein Klick auf das Kästchen hakt ab
- [ ] Auch das wird sofort gespeichert

## Tabellen

| Spalte | Spalte | Spalte |
|---|---|---|
| Tabellen | werden | gezeichnet |
| und bleiben | im Text | lesbar |

Klick in eine Zelle und schreib einfach. <kbd>Tab</kbd> und <kbd>Umschalt</kbd>+<kbd>Tab</kbd> wechseln die Zelle, <kbd>Enter</kbd> geht eine Zeile tiefer; in der letzten Zelle oder Zeile entsteht dabei eine neue Zeile. <kbd>Esc</kbd> bringt dich zurück in den Text. Mit der Tastatur kommst du so hinein: Pfeiltaste bis an die Tabelle, dann <kbd>Tab</kbd>. Fett, Links und Code schreibst du in der Zelle als Markdown.

Fährst du mit der Maus über die Tabelle, erscheinen links an der Zeile und oben an der Spalte kleine Griffe. Sie öffnen ein Menü zum Einfügen, Verschieben und Löschen von Zeilen und Spalten; in einer Zelle öffnet <kbd>Umschalt</kbd>+<kbd>F10</kbd> dasselbe Menü. Jeder Schritt lässt sich mit <kbd>Strg</kbd>+<kbd>Z</kbd> zurücknehmen.

Den Text der Tabelle zeigt der Knopf mit den spitzen Klammern unten rechts. Dort stehen die Spalten in Festbreitenschrift untereinander; hast du etwas geändert, richtet Dyadox beim Verlassen der Tabelle die senkrechten Striche auch im Text aus.

## Zitat und Code

> Inhalt statt Darstellung: In der Doku steht, *was* gilt.

```yaml
# Code-Blöcke bekommen Syntax-Hervorhebung
name: beispiel
```

## HTML mitten im Text

Wo Markdown nicht reicht, schreibst du HTML: <mark>markiert</mark>, <kbd>Tasten</kbd> oder <span style="color: var(--doc-primary)">farbiger Text in der Theme-Farbe</span>. Mehr dazu unter [Eigenes HTML](Darstellungen/Eigenes-HTML.md).
