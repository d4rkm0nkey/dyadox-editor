# Eigenes HTML

Dyadox ist nach oben offen: Wo die eingebauten Typen nicht reichen, schreibst du HTML, CSS und JavaScript. Am besten mit den Theme-Variablen (`var(--doc-…)`), dann passt es zum Rest der Doku.

## Direkt in der Seite

<div style="padding: 16px; border-radius: var(--doc-radius); color: var(--doc-primary-ink); background: linear-gradient(120deg, var(--doc-primary-fill), var(--doc-system-fill));">
  <strong>Freies HTML</strong> geht überall, auch direkt in einer Seite.
</div>

Fahr darüber und klick **✎ Bearbeiten**: Es öffnet sich der HTML-Editor, oben die Vorschau, unten HTML, CSS und JavaScript, ähnlich wie CodePen.

## Mit CSS und JavaScript

Für mehr als ein paar Zeilen nimmst du eine eigene `.viz`-Datei. Darin dürfen HTML, `<style>` und `<script>` beliebig gemischt werden. Diese hier liegt in `Darstellungen/Eigenes-HTML/zaehler.viz`:

![Zähler](Eigenes-HTML/zaehler.viz)

Jede Darstellung läuft für sich: Ihr CSS wirkt nicht auf den Rest der Seite, und `document` im Skript meint nur die eigene Darstellung.

Skripte laufen erst, wenn du sie für den Ordner erlaubst. Bis dahin steht über der Darstellung ein Hinweis, und der Knopf reagiert nicht. Klick dort auf **Skripte in diesem Ordner erlauben** oder wähle in der Befehlspalette **Diesem Ordner vertrauen**. Der Grund: Ein Skript kann deine Dateien lesen und ändern. Erlaube es deshalb nur für Doku, die du selbst geschrieben oder aus sicherer Quelle hast. Dyadox merkt sich die Erlaubnis in deinen eigenen Einstellungen, nicht in der Doku.

## Ein Beispiel aus der Praxis: Rechner für Wiederholungen

Eigenes HTML lohnt sich vor allem dort, wo der Leser etwas ausprobieren soll. Ein typischer Fall ist eine Betriebsdoku, die Konfigurationswerte erklärt. Hier ruft der Bestellservice den Zahlungsanbieter auf und wiederholt fehlgeschlagene Aufrufe mit wachsender Pause. Welche Werte zusammenpassen, sieht man in einer Tabelle schlecht. Im Rechner stellst du die Werte aus der Konfiguration ein und siehst sofort, ob alle Versuche in die Zeit passen, nach der das Gateway abbricht:

![Rechner für Wiederholungen](Eigenes-HTML/wiederholungen.viz)

Ändere zum Beispiel die Wiederholungen von 4 auf 3: Dann passt alles in die 30 Sekunden. Die Datei `wiederholungen.viz` besteht aus Eingabefeldern, etwas CSS mit den Theme-Variablen und einem kurzen Skript, das rechnet und die Zeitleiste zeichnet. In der gebauten Seite (`dyadox build`) laufen keine Skripte. Deshalb steht der Satz zum Standardfall schon fest im HTML.

## Klickbares Mockup im Vollbild

Bevor eine Seite gebaut wird, hilft ein Mockup, über das alle reden können: Produkt, Entwicklung und Support. Hier ist es die Kasse des Shops. Oben im Mockup stellst du ein, was der Zahlungsanbieter antwortet, und siehst, welche Meldung der Kunde dann bekommt. Der Support weiß damit, was ein Kunde meint, wenn er anruft, und die Entwicklung, welchen Text sie einbauen soll:

![Kasse als Mockup](Eigenes-HTML/kasse.viz)

Der Knopf **Probier mich aus** holt das Mockup mit `requestFullscreen()` in den Vollbildmodus. **Esc** oder **✕ Schließen** bringen dich zurück. Lässt der Browser kein Vollbild zu, legt sich das Mockup als Ebene über die ganze Seite.

## Eigenes HTML in einem Diagramm-Element: `<part>`

Mit `<part for="Name">` ersetzt du den Inhalt eines einzelnen Kastens durch eigenes HTML, hier ein Logo und zwei Zeilen Text beim Zahlungsanbieter:

![Systemkontext mit Logo](Eigenes-HTML/kontext.viz)

In der Datei `kontext.viz` steht dafür:

```html
<part for="Zahlungsanbieter">
  <img src="kontext/zahlung.svg" alt="" style="height:22px">
  <div style="font-size:12px">PayFlux<br>Karte, PayPal, Rechnung</div>
</part>
```

Mit der Maus geht das auch: Element im Diagramm-Editor markieren, dann **＋ HTML-Inhalt**.
