# Bearbeiten

Der Text ist immer die Quelle. Die Oberfläche ist eine zweite Ansicht darauf und schreibt nur **minimale Änderungen** zurück in den Text: Verschiebst du einen Kasten, ändert sich keine Zeile im Diagramm, nur seine Position in `layout.json`.

Zum Üben:

<c4-context direction="lr">
  Nutzerin [person] -> App: benutzt
  App -> Datenbank: speichert
  App --> Mail-Dienst [extern]: verschickt Mails
</c4-context>

## Zwei Wege in ein Diagramm

Fahr mit der Maus über eine Darstellung:

- **✎ Bearbeiten** öffnet den passenden Editor: Graph-Editor für Diagramme, Board-Editor, Zeitachsen-Editor oder Eigenschaften-Editor für Kennzahlen und Karten.
- **</> Quelltext** zeigt den Text des Blocks mit einer Vorschau daneben. Auch in dieser Vorschau kannst du mit der Maus arbeiten.

Im Editor steht der Cursor zuerst im Quelltext unter der Fläche, du kannst also gleich schreiben. <kbd>Strg</kbd>+<kbd>J</kbd> wechselt zwischen Quelltext und Fläche, in den Quelltext an die Zeile des gewählten Elements. Ein kleines Kästchen zeigt jeweils, wohin der Sprung geht. Das gilt in jedem Editor: Wo es statt einer Fläche eine Vorschau gibt (Spalten, Sequenz, Kanban, eigenes HTML …), springt <kbd>Strg</kbd>+<kbd>J</kbd> zwischen Vorschau und Quelltext. Hat ein Baustein keinen Text zwischen den Tags (etwa eine Kennzahl), springt es zwischen Vorschau und Eigenschaften.

<kbd>Esc</kbd> oder die Brotkrumen oben führen eine Ebene zurück, aus dem Quelltext genauso wie von der Fläche.

## Fehler werden beim Schreiben markiert

Dyadox liest mit: Ein Tippfehler im Diagramm, eine unbekannte Komponente oder ein falscher Wert bekommt eine Wellenlinie, rot bei Fehlern und gelb bei Warnungen, und die Zeilennummer nimmt dieselbe Farbe an. Es wartet, bis du eine Pause machst, damit nicht mitten im Wort etwas rot wird.

```html
<flow>
  Bestellung => Prüfen [farge]
</flow>
```

Hier ist `=>` markiert, weil es diesen Pfeil nicht gibt, und `[farge]`, weil es fast `[frage]` ist. Zeigst du mit der Maus auf eine markierte Stelle, sagt ein kleines Fenster, was nicht stimmt. Ist klar, was du gemeint hast, setzt ein Knopf es ein, hier **Ersetzen durch ->**.

In der Ansicht **Text** und im Quelltext eines Diagramms zeigt die Leiste am unteren Rand den Fehler am Cursor, sonst den nächsten, und wie viele es sind. Bearbeitest du die Seite mit gezeichneten Darstellungen, erscheint die Leiste, sobald der Cursor auf einer markierten Zeile steht. <kbd>F8</kbd> springt zum nächsten Fehler, <kbd>Umschalt</kbd>+<kbd>F8</kbd> zum vorigen, <kbd>Strg</kbd>+<kbd>.</kbd> behebt den am Cursor. In der Ansicht **Lesen** ist nichts markiert.

Die Regeln sind die von [`dyadox check`](Befehl.md). Was alle Seiten braucht, etwa ein Element, das auf einer anderen Seite anders geschrieben ist, meldet nur der Befehl.

## Was geht mit der Maus?

| Ich will … | So geht's |
|---|---|
| ein Element anlegen | **＋ Element** oder Doppelklick auf eine freie Stelle. In einer Gruppe landet es in der Gruppe. Ist ein Element markiert, wird das neue gleich damit verbunden. |
| umbenennen | Doppelklick auf das Element, oder markieren und <kbd>Enter</kbd> |
| verbinden | Zeiger auf ein Element, dann einen der **blauen Punkte** am Rand auf ein anderes ziehen. Auf einer freien Stelle losgelassen, entsteht dort ein neues, verbundenes Element. Danach fragt ein Dialog nach der Beschriftung. Per Tastatur: <kbd>C</kbd> |
| Verbindung umhängen | Verbindung anklicken und einen der runden Griffe an ihren Enden auf ein anderes Element ziehen. Die Art des Pfeils wählst du im Seitenbereich. |
| Verbindung beschriften | Linie oder Beschriftung doppelt anklicken |
| verschieben | ziehen. Die Position wird gemerkt, eine kleine Nadel oben rechts am Kasten zeigt das. Linien weichen anderen Kästen aus. |
| Position freigeben | **Position lösen** im Seitenbereich oder <kbd>P</kbd> für die Markierung; <kbd>Umschalt</kbd>+<kbd>P</kbd> löst alle |
| mehrere markieren | <kbd>Umschalt</kbd>/<kbd>Strg</kbd> + Klick, Rahmen auf freier Fläche ziehen (auch unter dem Diagramm) oder <kbd>Strg</kbd>+<kbd>A</kbd> |
| kopieren, einfügen, duplizieren | <kbd>Strg</kbd>+<kbd>C</kbd>, <kbd>Strg</kbd>+<kbd>V</kbd>, <kbd>Strg</kbd>+<kbd>D</kbd>. Kopiert wird die Kurzschreibweise der markierten Elemente und der Verbindungen zwischen ihnen, sie passt also auch in ein anderes Diagramm oder einen Text. Kopien bekommen einen eigenen Schlüssel und stehen versetzt neben dem Original. |
| ausrichten, verteilen | bei mehreren markierten Elementen die Knöpfe im Seitenbereich oder die Befehlspalette: links, mittig, rechts, oben, unten; gleichmäßig verteilen waagerecht (<kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>H</kbd>) oder senkrecht (<kbd>Alt</kbd>+<kbd>Umschalt</kbd>+<kbd>V</kbd>). Beim Ziehen rastet ein Element an Kanten und Mitten seiner Nachbarn ein, eine Hilfslinie zeigt das. |
| löschen | <kbd>Entf</kbd> |
| fein verschieben | Pfeiltasten, mit <kbd>Umschalt</kbd> größere Schritte |
| eigenes HTML in ein Element | **＋ HTML-Inhalt** im Graph-Editor, siehe [Eigenes HTML](Darstellungen/Eigenes-HTML.md) |

## Kennzahlen und Karten

**✎ Bearbeiten** an einer Kennzahl öffnet ein Formular mit allen Feldern. Felder mit festen Werten (z. B. `status`) erscheinen als Auswahl.

<kpi label="Ändere mich" value="42" status="neutral" note="✎ Bearbeiten → Bewertung auf „gut“ stellen"></kpi>

## Wo Positionen stehen

Positionen stehen in einer `layout.json` im Ordner der Datei, zu der das Diagramm gehört: für ein Diagramm direkt im Text (wie oben) in `Seite/layout.json`, für eine Darstellung `Seite/name.viz` in `Seite/name/layout.json`. Schlüssel ist die `id` des Diagramms; beim ersten Verschieben setzt Dyadox sie selbst (`id="flow-1"`), sonst ändert sich am Text nichts. Benennst du die Seite um oder verschiebst sie, wandern die Positionen mit. Nur eigenes HTML in einem Element braucht eine eigene Datei: Dann fragt Dyadox **In eigene Datei auslagern?**, und die Positionen ziehen mit um.

Enthält eine `.viz`-Datei genau ein Diagramm, öffnet **✎ Bearbeiten** direkt dessen Editor, auch wenn daneben noch eine Legende oder CSS steht. Dann erscheint oben die Leiste **Ganze Datei bearbeiten**: Sie führt in den HTML-Editor für die ganze Datei. Dort öffnet **✎ … bearbeiten** an einem Diagramm wieder dessen eigenen Editor.

<card title="Probier's aus" tone="erfolg">
Zieh im Diagramm oben einen Kasten woanders hin. Das Diagramm bleibt im Text und bekommt eine `id`, die Position steht in `Bearbeiten/layout.json`.
</card>
