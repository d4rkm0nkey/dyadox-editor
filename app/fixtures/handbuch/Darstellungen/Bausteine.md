# Bausteine

Kleine Teile, aus denen sich Übersichten und Lagebilder bauen lassen.

## Kennzahl

<columns>
  <kpi label="Antwortzeit" value="180" unit="ms" trend="-20" status="gut" history="240, 220, 230, 205, 200, 180"></kpi>
  <kpi label="Fehlerquote" value="2,1" unit="%" trend="+0,8" status="warnung" note="Zahlungsanbieter langsam"></kpi>
  <kpi label="Offene Tickets" value="37" status="schlecht"></kpi>
</columns>

```html
<kpi label="Antwortzeit" value="180" unit="ms" trend="-20" status="gut"></kpi>
```

`status` ist `neutral`, `gut`, `warnung` oder `schlecht`. `history="240, 220, 205, 180"` zeichnet frühere Werte als kleine Linie (Sparkline).

## Karte

<columns>
  <card title="Info" tone="info">Inhalt darf **Markdown** sein.</card>
  <card title="Warnung" tone="warnung">Oder <em>HTML</em>.</card>
  <card title="Gefahr" tone="gefahr">Töne: info, warnung, gefahr, erfolg.</card>
  <card title="Erfolg" tone="erfolg">Ohne `tone` ist sie neutral.</card>
</columns>

## Spalten

Jedes Element in `<columns>` ist eine Spalte. `widths` legt die Breiten fest. Auf schmalen Bildschirmen stehen die Spalten untereinander.
<columns widths="2fr 1fr">
  <card title="Breit">2fr</card>
  <card title="Schmal">1fr</card>
</columns>

Spalten dürfen auch Diagramme enthalten, und Diagramme dürfen in Karten stehen. Alles lässt sich verschachteln.

### Text neben einem Diagramm

Für normalen Text in einer Spalte gibt es `<column>`. Alles darin ist eine Spalte, auch mehrere Absätze, Überschriften, Listen und Diagramme. Ohne `<column>` wäre jeder Absatz eine eigene Spalte.

<columns widths="2fr 3fr" align="mittig">
<column>

**Wie eine Retoure läuft**

Der Kunde meldet die Retoure im Portal an. Das Lager prüft die Ware, danach bekommt der Kunde sein Geld zurück.

- Prüfung innerhalb von zwei Tagen
- Gutschrift am selben Tag

</column>
<column>

<flow direction="tb">
  Angemeldet -> Eingegangen
  Eingegangen -> Geprüft
  Geprüft -> Gutgeschrieben
</flow>

</column>
</columns>

```html
<columns widths="2fr 3fr" align="mittig">
<column>

**Wie eine Retoure läuft**

Der Kunde meldet die Retoure im Portal an. …

</column>
<column>

<flow direction="tb">
  Angemeldet -> Eingegangen
  Eingegangen -> Geprüft
  Geprüft -> Gutgeschrieben
</flow>

</column>
</columns>
```

Lass um den Inhalt einer `<column>` je eine Leerzeile. Dann zeigen auch GitLab und GitHub den Text als Markdown an, die Spalten stehen dort untereinander. `align` richtet Spalten unterschiedlicher Höhe aus: `oben` (Standard), `mittig` oder `unten`. Text außerhalb von `<column>` zeigt Dyadox nicht an, sobald eine `<column>` da ist.

Mehr als Spalten nebeneinander gibt es bewusst nicht. Wer Kacheln frei anordnen will, nimmt ein Board, und für alles Weitere gibt es [eigenes HTML](Eigenes-HTML.md).

## Board

Auf einem Board liegen Kacheln frei positioniert. Jedes Element braucht eine `id`. Die Positionen stehen nicht im Text, sondern in `layout.json` im Ordner der Seite. So bleibt der Text kurz.

Dieses Board liegt als eigene Datei in `Darstellungen/Bausteine/lagebild.viz`:

![Lagebild](Bausteine/lagebild.viz)

<card title="Probier's aus" tone="erfolg">
Fahr über das Lagebild, klick <b>✎ Bearbeiten</b> und zieh die Kacheln herum. Kommt eine Kante oder Mitte in die Nähe der einer anderen Kachel, rastet sie dort ein und eine Hilfslinie zeigt die Ausrichtung. Mit <kbd>Esc</kbd> kommst du zurück. Die neue Anordnung steht danach in <code>layout.json</code>. Auf dem Handy ziehst du eine Kachel an ihrer Leiste und vergrößerst sie an der Ecke; neue Bausteine holst du über <b>Hinzufügen</b>.
</card>
