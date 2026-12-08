# Einstieg

## Die Oberfläche

<board height="260">
  <card id="baum" title="① Dateibaum" tone="info">Alle Seiten der Doku. Eine Seite und ihr gleichnamiger Ordner sind **ein** Eintrag.</card>
  <card id="krumen" title="② Brotkrumen">Wo du gerade bist: Seite → Darstellung → Element. <kbd>Esc</kbd> geht eine Ebene zurück.</card>
  <card id="editor" title="③ Editor" tone="erfolg">Die Seite selbst. Hier schreibst du und siehst die Darstellungen direkt im Text.</card>
  <card id="panel" title="④ Panel">Rechts: Eigenschaften, Quelltext oder der KI-Assistent.</card>
</board>

*Dieses Bild ist ein Board: Die Karten lassen sich mit **✎ Bearbeiten** frei verschieben. Wie das genau geht, steht auf [Bearbeiten](Bearbeiten.md).*

## Drei Ansichten einer Seite

Im Editor wählst du, wie du die Seite siehst (auch über die Befehlspalette, Stichwort „Modus“):

| Modus | Wofür |
|---|---|
| **Bearbeiten** | Standard. Markdown-Zeichen wie `**` oder `#` siehst du nur in der Zeile mit dem Cursor. Darstellungen erscheinen fertig gezeichnet. |
| **Lesen** | Die Seite ohne Bearbeitungshilfen und ohne Cursor, in lesbarer Breite, z. B. zum Vorlesen oder Teilen des Bildschirms. Hat das Fenster Platz, steht rechts eine Gliederung der Abschnitte; ein Klick springt hin. |
| **Text** | Der reine Markdown-Text, so wie er in der Datei steht, mit Zeilennummern. |

Die Ansicht gilt nur für das Fenster, in dem du sie wechselst, und bleibt beim Neuladen erhalten. Andere Fenster und Projekte behalten ihre Ansicht. Mit welcher Ansicht neue Fenster starten, legst du in den Einstellungen unter „Standard-Ansicht“ fest.

Die Seitenbreite (Lesbar, Breit, Voll) stellst du in den Einstellungen für alle Seiten ein; sie gilt beim Bearbeiten, gelesen wird immer in lesbarer Breite. Standard ist „Lesbar“: Der Text steht in einer Spalte mit gut lesbarer Zeilenlänge, Tabellen und Diagramme dürfen breiter werden, so weit das Fenster Platz hat. Dieselbe Aufteilung hat die mit `dyadox build` gebaute Seite.

Braucht eine Seite mehr Platz, z. B. für ein großes Board, stellst du ihre Breite im Menü „…“ oben rechts unter „Breite dieser Seite“ ein, oder über die Befehlspalette (<kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>P</kbd>, dann „Seitenbreite“). Dyadox schreibt dann `width: wide` oder `width: full` in den Seitenkopf. Das gilt beim Bearbeiten, beim Lesen und in der gebauten Seite, für alle, die die Seite öffnen. „Standard“ entfernt die Zeile wieder. In der Ansicht „Lesen“ ist die Auswahl gesperrt, weil sie die Datei ändert.

## Speichern

Du musst nichts tun. Dyadox speichert nach einer kurzen Pause selbst. <kbd>Strg</kbd>+<kbd>S</kbd> speichert sofort. Ändert jemand die Datei außerhalb (Git, VS Code), lädt Dyadox sie neu. Löscht jemand die offene Seite außerhalb, zeigt Dyadox einen Hinweis. Du kannst sie dann mit deinem letzten Text wieder anlegen.

## Rückgängig

<kbd>Strg</kbd>+<kbd>Z</kbd> und <kbd>Strg</kbd>+<kbd>Y</kbd> (oder ↶ ↷ oben rechts) gelten für **alle** Editoren und Dateien gemeinsam. Hast du ein Element im Diagramm verschoben und danach Text getippt, nimmt das zweite Rückgängig auch das Verschieben zurück.

## Links folgen

Ein Link wie [Seiten](Seiten.md) öffnet sich mit <kbd>Strg</kbd> + Klick oder mit <kbd>Strg</kbd>+<kbd>Enter</kbd>, wenn der Cursor darauf steht. <kbd>Alt</kbd>+<kbd>←</kbd> geht zurück.

<card title="Probier's aus" tone="erfolg">
Stell den Cursor auf den Link oben und drück <kbd>Strg</kbd>+<kbd>Enter</kbd>. Mit <kbd>Alt</kbd>+<kbd>←</kbd> kommst du wieder hierher.
</card>
