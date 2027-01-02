# Tastatur

Jede Aktion in Dyadox ist ein Befehl. Jeden Befehl erreichst du über die Tastatur, die Maus ist nie nötig. Nach einem Mausklick zeigt Dyadox unten kurz, welches Kürzel es dafür gegeben hätte.

<card title="Auf dem Mac" tone="info">
Dieses Handbuch schreibt die Kürzel für Windows und Linux. Auf dem Mac gilt: <kbd>Strg</kbd> → <kbd>⌘</kbd>, <kbd>Alt</kbd> → <kbd>⌥</kbd>, <kbd>Umschalt</kbd> → <kbd>⇧</kbd>. Die Kürzel-Übersicht in der App (<kbd>?</kbd>) zeigt sie immer passend zu deinem Rechner.
</card>

## Die drei wichtigsten Kürzel

<columns>
  <card title="Strg + K" tone="info">**Suchen.** Seiten und Darstellungen finden. Mit `>` am Anfang: Befehle. Mit `#` oder `@`: Überschriften der Seite. Auch <kbd>/</kbd> oder <kbd>Strg</kbd>+<kbd>P</kbd>.</card>
  <card title="Strg + Umschalt + P" tone="info">**Befehlspalette.** Alle Befehle mit ihren Kürzeln, auch Einstellungen. Auch <kbd>F1</kbd>.</card>
  <card title="?" tone="info">**Kürzel-Übersicht.** Alles, was gerade geht. Im Text: <kbd>Strg</kbd>+<kbd>#</kbd> (US-Tastatur: <kbd>Strg</kbd>+<kbd>/</kbd>).</card>
</columns>

## Bewegen

| Kürzel | Wirkung |
|---|---|
| <kbd>Strg</kbd>+<kbd>ö</kbd> | **Sprungmodus**: An allem Anklickbaren erscheinen Buchstaben. Tippen = Klicken. (US: <kbd>Strg</kbd>+<kbd>;</kbd>) |
| <kbd>F6</kbd> / <kbd>Umschalt</kbd>+<kbd>F6</kbd> | nächster / vorheriger Bereich: Baum → Brotkrumen → Editor → Panel |
| <kbd>G</kbd> <kbd>H</kbd> | Startseite |
| <kbd>G</kbd> <kbd>P</kbd> | übergeordnete Seite |
| <kbd>G</kbd> <kbd>T</kbd> / <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>E</kbd> | zum Dateibaum |
| <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>B</kbd> | Dateibaum aus- und wieder einblenden (Knopf links in der Kopfleiste). Seine Breite ziehst du an der rechten Kante oder stellst sie dort mit <kbd>←</kbd> <kbd>→</kbd> ein. |
| <kbd>G</kbd> <kbd>E</kbd> | zum Editor |
| <kbd>Alt</kbd>+<kbd>←</kbd> / <kbd>→</kbd> | zurück / vor im Verlauf |
| <kbd>Strg</kbd>+<kbd>Enter</kbd> | öffnen, was unter dem Cursor steht: Link, Darstellung, Diagramm |
| <kbd>F8</kbd> / <kbd>Umschalt</kbd>+<kbd>F8</kbd> | nächster / voriger [markierter Fehler](Bearbeiten.md#fehler-werden-beim-schreiben-markiert) |
| <kbd>Strg</kbd>+<kbd>.</kbd> | den Fehler oder den kaputten Link am Cursor beheben |
| <kbd>Esc</kbd> | eine Ebene zurück |
| <kbd>↓</kbd> <kbd>↑</kbd> / <kbd>J</kbd> <kbd>K</kbd> | in der Ansicht **Lesen**: Seite scrollen. <kbd>Esc</kbd> führt dort zur Seite im Dateibaum. |

Zwei Buchstaben wie <kbd>G</kbd> <kbd>H</kbd> drückst du nacheinander, nicht gleichzeitig. Sie wirken, wenn der Cursor nicht im Text steht.

## Suchen

| Kürzel | Wirkung |
|---|---|
| <kbd>Strg</kbd>+<kbd>F</kbd> | **in der Seite suchen.** Die Leiste zählt alle Treffer der Seite und kann ersetzen. Markierter Text wird zum Suchbegriff. Im Lesemodus nur suchen. |
| <kbd>Enter</kbd> / <kbd>Umschalt</kbd>+<kbd>Enter</kbd> | nächster / vorheriger Treffer |
| <kbd>Esc</kbd> | Leiste schließen, zurück in den Text |
| <kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>F</kbd> | suchen und ersetzen in allen Seiten. „In allen Seiten weitersuchen“ in der Leiste nimmt den Suchbegriff und die Schalter mit. |

## Im Dateibaum

| Kürzel | Wirkung |
|---|---|
| <kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> | bewegen, auf- und zuklappen |
| <kbd>Enter</kbd> / <kbd>Leertaste</kbd> | öffnen und in den Editor / öffnen und im Baum bleiben |
| <kbd>Umschalt</kbd>+<kbd>Enter</kbd> | Unterseiten auf- und zuklappen, ohne die Seite zu öffnen |
| <kbd>F2</kbd>, <kbd>Entf</kbd> | umbenennen, löschen |
| <kbd>Strg</kbd>+<kbd>X</kbd>, <kbd>Strg</kbd>+<kbd>V</kbd> | verschieben |
| <kbd>.</kbd> | Bilder und Darstellungen der Seiten ein-/ausblenden |
| <kbd>Umschalt</kbd>+<kbd>F10</kbd> | Aktionsmenü |

## Vim-Modus

Für Vim-Fans: Befehlspalette → „Tastenkürzel-Vorlage: Vim“. Dann gilt:

- Im Text ein Neovim-artiger Vim-Modus. `y` und `p` benutzen die System-Zwischenablage. <kbd>Strg</kbd>+<kbd>C</kbd> und <kbd>Strg</kbd>+<kbd>V</kbd> funktionieren weiter wie gewohnt. Block-Markierung mit <kbd>Strg</kbd>+<kbd>Q</kbd> oder <kbd>Strg</kbd>+<kbd>Alt</kbd>+<kbd>V</kbd>.
- Im Baum <kbd>H</kbd> <kbd>J</kbd> <kbd>K</kbd> <kbd>L</kbd>, <kbd>G</kbd> <kbd>G</kbd> und <kbd>Umschalt</kbd>+<kbd>G</kbd>.
- Im Normal-Modus blättert <kbd>Strg</kbd>+<kbd>F</kbd> wie in Vim eine Seite weiter, gesucht wird mit `/`. Im Einfüge-Modus öffnet <kbd>Strg</kbd>+<kbd>F</kbd> die Suchleiste.

Nur den Vim-Modus im Text schaltest du mit „Vim-Modus im Text ein/aus“ um.

## Tasten zeigen

Für Aufnahmen und Vorführungen: Befehlspalette → „Gedrückte Tasten anzeigen ein/aus“. Dann steht jede Taste groß am unteren Rand, bei einem Kürzel auch der Befehl dazu. Was du in ein Passwortfeld tippst, erscheint nicht.

## Eigene Kürzel

Eigene Tastenkürzel stehen in `~/.config/dyadox/keybindings.json`. Das Tastaturlayout (Deutsch oder US) erkennt Dyadox selbst; in der Befehlspalette kannst du es unter „Tastaturlayout“ festlegen.
