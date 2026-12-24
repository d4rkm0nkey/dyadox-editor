# Seiten

## Jede Seite ist auch ein Ordner

Auf der Festplatte liegen eine Datei und ein Ordner mit gleichem Namen nebeneinander:

```
Seiten.md            ← diese Seite
Seiten/              ← ihr Ordner
  Beispiel.md        ← eine Unterseite
```

Im Dateibaum erscheinen beide als **ein** Eintrag. Er zeigt den Titel der Seite: `title:` im Seitenkopf, sonst die Überschrift am Anfang der Seite. Den Dateinamen siehst du, wenn du mit der Maus auf den Eintrag zeigst, und beim Umbenennen. Im Ordner einer Seite liegen ihre Unterseiten, ihre Darstellungen (`.viz`), Bilder und gespeicherte Positionen (`layout.json`).

<flow>
  Seite anlegen [start] -> Unterseite anlegen: ⋯ → Neue Unterseite
  Unterseite anlegen -> Ordner entsteht
  Ordner entsteht -> Fertig [ende]
</flow>

Probier es an der Unterseite [Beispiel](Seiten/Beispiel.md) aus.

## Anlegen, umbenennen, löschen

| Ich will … | So geht's |
|---|---|
| eine Seite anlegen | **⋯** am Eintrag im Baum oder Rechtsklick → *Neue Unterseite*. Kürzel: <kbd>Strg</kbd>+<kbd>Alt</kbd>+<kbd>N</kbd> |
| eine Seite aus einer Vorlage anlegen, z. B. eine Entscheidung mit fortlaufender Nummer | **⋯** → *Neue Seite aus Vorlage …*, siehe [Entscheidungen und Vorlagen](Entscheidungen.md#vorlagen) |
| sehen, wer auf eine Seite verlinkt | ans Ende der Seite scrollen („Verlinkt von“) oder Befehlspalette → *Verlinkt von …* |
| umbenennen | **⋯** → *Umbenennen* oder im Baum <kbd>F2</kbd>. **Alle Links auf die Seite werden angepasst.** |
| verschieben | Eintrag im Baum auf eine andere Seite ziehen, oder <kbd>Strg</kbd>+<kbd>X</kbd> und am Ziel <kbd>Strg</kbd>+<kbd>V</kbd>, oder <kbd>Strg</kbd>+<kbd>Alt</kbd>+<kbd>M</kbd>. Ordner und Links ziehen mit. |
| löschen | **⋯** → *Löschen* oder im Baum <kbd>Entf</kbd>; im Dialog ist „Abbrechen“ ausgewählt, <kbd>Tab</kbd> führt zu „Löschen“ |
| Bilder und Darstellungen einer Seite sehen | im Baum <kbd>.</kbd> drücken: blendet die Elemente der Seiten ein und aus |

## Links

Ein Link auf eine andere Seite ist ein normaler Markdown-Link mit dem Pfad zur Datei:

```markdown
Mehr dazu unter [Darstellungen](Darstellungen.md).
```

Pfade gehen wie überall in Markdown **von der Datei aus, in der der Link steht**. Aus `Seiten/Beispiel.md` heraus zeigt also `../Seiten.md` auf diese Seite. Beim Umbenennen und Verschieben passt Dyadox alle betroffenen Links selbst an.

### Auf eine Überschrift verlinken

Bei langen Seiten ist ein Link auf den passenden Abschnitt hilfreicher als einer auf die ganze Seite. Dafür hängst du `#` und den Anker der Überschrift an:

```markdown
Wie Links funktionieren, steht unter [Links](Seiten.md#links).
Weiter unten auf dieser Seite: [Die Startseite](#die-startseite).
```

Der Anker entsteht aus der Überschrift wie in GitLab: alles klein, Satzzeichen fallen weg, Leerzeichen werden zu `-`, Umlaute bleiben. Aus „Größe & Gewicht“ wird `größe-gewicht`. Gibt es dieselbe Überschrift zweimal auf einer Seite, heißt der zweite Anker `-1` am Ende.

Den Anker musst du nicht selbst bilden:

- **Kopieren:** Fahr mit der Maus über eine Überschrift und klick auf das Link-Symbol dahinter. Oder setz den Cursor in den Abschnitt und wähl in der Befehlspalette (<kbd>Strg</kbd>+<kbd>Umschalt</kbd>+<kbd>P</kbd>) **Link auf Abschnitt kopieren**. Fügst du den Link mit <kbd>Strg</kbd>+<kbd>V</kbd> in eine andere Seite ein, rechnet Dyadox den Pfad passend um.
- **Tippen:** Nach `](Seite.md#` oder `](#` schlägt Dyadox die Überschriften der Zielseite vor.

<card title="Probier's aus" tone="erfolg">
Klick auf das <b>#</b> neben „Die Startseite“ unten, geh auf eine andere Seite und füg den Link mit <kbd>Strg</kbd>+<kbd>V</kbd> ein. <kbd>Strg</kbd>+Klick darauf springt genau zu diesem Abschnitt.
</card>

Benennst du eine Überschrift um, bietet Dyadox an, alle Links auf den alten Anker mitzuändern. Zeigt ein Anker ins Leere, wird der Link als kaputt markiert, und <kbd>Strg</kbd>+<kbd>.</kbd> schlägt die passende Überschrift vor.

## Die Startseite

`README.md` im Doku-Ordner ist die Startseite. Sie steht nicht im Baum, sondern ist über **Start** in den Brotkrumen erreichbar oder mit den Tasten <kbd>G</kbd> <kbd>H</kbd> (nacheinander).
