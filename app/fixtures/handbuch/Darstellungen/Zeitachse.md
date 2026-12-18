# Zeitachse

Roadmaps sind in Dyadox eine ganz normale Seite mit einer `<timeline>`. Kein eigenes Werkzeug, keine eigene Datenbank.

<timeline year="2026" today="2026-12">
  ◆ Start: Feb
  ◆ Go-live: Okt
  == Team Shop ==
  Neuer Checkout [fertig]: Jan–Apr
    Zahlarten zusammengelegt
    Gast-Bestellung
  Suche [läuft]: Mai–Dez
  == Team Lager ==
  Neue Scanner [geplant]: Q3
  Umzug Halle 2 [risiko]: Jun–Nov
    Bauamt hat noch nicht freigegeben
  Neuer Checkout -> Suche
</timeline>

Fahr mit der Maus über einen Balken: Die eingerückten Zeilen erscheinen als Tooltip.

## Schreibweise

| Zeile | Bedeutung |
|---|---|
| `== Bereich ==` | neues Band, z. B. Team oder Thema |
| `Vorhaben: Jan–Mär` | Balken; auch `01-03`, `Q2` oder `2026-11 .. 2027-02` |
| `Vorhaben [läuft]: Q2` | Status: `geplant`, `läuft`, `fertig`, `risiko` |
| eingerückte Zeile | Detail im Tooltip |
| `◆ Meilenstein: Jun` | Meilenstein (auch `* Name: Jun`); vor dem ersten Bereich gilt er für alle |
| `Neuer Checkout -> Suche` | Abhängigkeit, auch als Kette `A -> B -> C` |
| `year="2026"` | Jahr für Angaben ohne Jahr |
| `from="2026-01" to="2027-06"` | sichtbarer Zeitraum |
| `today="aus"` | Heute-Linie ausblenden, oder fester Monat wie `2026-06` |
| `scale="quartal"` | Einteilung der Achse: `monat`, `quartal` oder `jahr`; ohne Angabe nach der Breite |

Eine Abhängigkeit erscheint als Linie vom Ende des einen zum Anfang des anderen Balkens. Beginnt der zweite, bevor der erste endet, wird die Linie rot und `dyadox check` gibt eine Warnung aus.

## Mit der Maus

Mit **✎ Bearbeiten** öffnet sich der Zeitachsen-Editor: Balken ziehen verschiebt den Zeitraum, an den Enden ziehen ändert Anfang und Ende. Auf freier Fläche über einen Zeitraum aufziehen legt dort einen Balken an, ein Doppelklick in der Zeile „Gesamt“ einen Meilenstein. Wer einen Balken umbenennt, benennt ihn auch in den Abhängigkeiten um. Im Text ändert sich genau die eine Zeile. Auf dem Handy wählt Antippen aus, und Balken und ihre Enden ziehst du mit dem Finger. Ein Finger auf freier Fläche scrollt dort die Zeitachse, neue Balken legst du mit zweimal Tippen an. Die Eigenschaften kommen von unten, ✕ schließt sie.
