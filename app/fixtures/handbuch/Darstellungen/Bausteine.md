# Bausteine

Kleine Teile, aus denen sich Übersichten und Lagebilder bauen lassen.

## Kennzahl

<columns>
  <kpi label="Antwortzeit" value="180" unit="ms" trend="-20" status="gut"></kpi>
  <kpi label="Fehlerquote" value="2,1" unit="%" trend="+0,8" status="warnung" note="Zahlungsanbieter langsam"></kpi>
  <kpi label="Offene Tickets" value="37" status="schlecht"></kpi>
</columns>

```html
<kpi label="Antwortzeit" value="180" unit="ms" trend="-20" status="gut"></kpi>
```

`status` ist `neutral`, `gut`, `warnung` oder `schlecht`.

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

## Board

Auf einem Board liegen Kacheln frei positioniert. Jedes Element braucht eine `id`. Die Positionen stehen nicht im Text, sondern in `layout.json` im Ordner der Seite. So bleibt der Text kurz.

Dieses Board liegt als eigene Datei in `Darstellungen/Bausteine/lagebild.viz`:

![Lagebild](Bausteine/lagebild.viz)

<card title="Probier's aus" tone="erfolg">
Fahr über das Lagebild, klick <b>✎ Bearbeiten</b> und zieh die Kacheln herum. Mit <kbd>Esc</kbd> kommst du zurück. Die neue Anordnung steht danach in <code>layout.json</code>.
</card>
