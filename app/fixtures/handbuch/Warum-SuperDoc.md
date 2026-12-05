# Warum SuperDoc

Gute Doku scheitert selten am Wissen. Sie scheitert an der Pflege. Das Diagramm liegt in einem anderen Werkzeug, die Seite in einem Wiki weit weg vom Code, und nach drei Monaten stimmt beides nicht mehr. SuperDoc dreht das um: Die Doku liegt als Text direkt neben dem Code, sieht trotzdem gut aus und lässt sich von Menschen **und** von einer KI zuverlässig pflegen.

<columns>
  <kpi label="Quelle der Wahrheit" value="1" note="Textdateien im Ordner"></kpi>
  <kpi label="Formate zum Lernen" value="1" note="Markdown mit Tags und HTML"></kpi>
  <kpi label="Eingebaute KI" value="0" status="gut" note="du bringst deine eigene mit"></kpi>
</columns>

## Die Grundsätze

<columns>
  <card title="Text ist die Quelle" tone="info">Jede Seite und jedes Diagramm ist Text. Die Oberfläche ist nur eine zweite Ansicht darauf. Was du mit der Maus änderst, landet als kleine, lesbare Änderung im Text.</card>
  <card title="Inhalt statt Darstellung" tone="info">In der Seite steht, **was** gilt. **Wie** es aussieht, legen Diagrammtypen und das Theme fest. Niemand verliert Zeit mit Pfeilen und Farben.</card>
  <card title="Normale Dateien" tone="info">Markdown in einem Ordner, versioniert mit Git. Du kannst jederzeit aufhören, SuperDoc zu nutzen, und behältst lesbare Dateien.</card>
</columns>

<columns>
  <card title="Einheitlich durch Wiederverwendung">Ein Diagrammtyp wird einmal beschrieben und sieht danach überall gleich aus. Die Doku wirkt wie aus einem Guss, auch wenn viele daran schreiben.</card>
  <card title="Nach oben offen">Reicht ein Baustein nicht, schreibst du HTML, CSS oder einen eigenen Diagrammtyp. Du stößt an keine Decke.</card>
  <card title="Deine Daten, deine KI">Alles läuft auf deinem Rechner. Eine KI bindest du selbst an, und die Doku verlässt den Rechner nur, wenn du das willst.</card>
</columns>

## Für KI-Entwickler

Wenn ein Agent wie Claude Code, Codex oder Cursor einen großen Teil deines Codes schreibt, wächst der Code schneller, als ein Mensch die Doku nachziehen kann. Die naheliegende Antwort: Der Agent pflegt die Doku gleich mit, im selben Merge Request wie den Code. Dafür muss die Doku aber ein Format haben, mit dem ein Agent sicher umgehen kann. Genau dafür ist SuperDoc gebaut.

### Alles ist Text, den ein Modell versteht

Ein Bild kann ein Agent nicht ändern. Eine Zeichnung mit Koordinaten kann er nur schlecht ändern. Ein SuperDoc-Diagramm ist dagegen ein paar Zeilen Kurzschreibweise:

```html
<c4-context>
  Kundin [person] -> Shop: schickt Ware zurück
  Shop -> Lager: meldet Retoure
  Shop -> Zahlungsanbieter [extern]: erstattet Betrag
</c4-context>
```
<c4-context>
  Kundin [person] -> Shop: schickt Ware zurück
  Shop -> Lager: meldet Retoure
  Shop -> Zahlungsanbieter [extern]: erstattet Betrag
</c4-context>
Die Anordnung rechnet SuperDoc selbst aus. Verschiebt ein Mensch später einen Kasten mit der Maus, landet die Position in einer eigenen Datei (`layout.json`). Der Text des Diagramms bleibt kurz, und der Agent muss nie Pixel schätzen. Für die KI als **Leserin** gilt dasselbe: Ein Diagramm als Text ist für ein Modell viel besser zu verstehen als jedes Bild.

### Rückmeldung statt Raten

Ein Agent schreibt schnell, aber er sieht nicht, was er angerichtet hat. `superdoc check` prüft die ganze Doku ohne Browser: Links und Anker, bekannte Komponenten und ihre Attribute, die Kurzschreibweise der Diagramme und eigene Diagrammtypen. Jeder Befund nennt Datei, Zeile und Spalte:

```text
Retoure.md:7:35  Fehler  „status“ von <kpi> ist „super“. Möglich: neutral, gut, warnung, schlecht
Retoure.md:9:41  Fehler  Link-Ziel Retoure/Gutschrift.md fehlt

2 Fehler in 22 Dateien
```

Mit `--json` bekommt der Agent dieselben Befunde maschinenlesbar. So entsteht eine Schleife, die ohne Menschen auskommt:

<flow>
  Agent ändert Code [start] -> Agent passt Doku an
  Agent passt Doku an -> superdoc check
  superdoc check -> Agent passt Doku an: Fehler mit Ort
  superdoc check -> Mensch prüft im MR [ende]: alles sauber
</flow>

### Der Agent weiß, was es gibt

`superdoc docs` schreibt eine knappe Anleitung in `AGENTS.md`: die Regeln der Doku und alle Diagrammtypen mit Attributen und Beispiel. Sie wird aus den Komponenten **erzeugt** und veraltet deshalb nicht. Fehlt eine `CLAUDE.md`, legt der Befehl sie mit einem Verweis darauf an. Dein eigener Text in der Datei bleibt erhalten.

Braucht der Agent einen Diagrammtyp, den es noch nicht gibt, legt er ihn selbst an: eine Beschreibungsdatei in `components/`, ganz ohne Programmcode (siehe [Anpassen](Anpassen.md)). Ab dann steht der Typ allen zur Verfügung, mit Editor und im Firmen-Theme.

### Prüfen, wo ihr ohnehin prüft

Die Doku liegt im Repository. Also läuft sie durch denselben Prozess wie der Code:

| Wo | Was |
|---|---|
| Merge Request | der Text-Diff ist lesbar, auch der von Diagrammen |
| Pipeline | `superdoc check --changed --format gitlab` zeigt Befunde direkt an der Zeile im MR; auch `sarif` und `junit` gehen |
| Pipeline | `superdoc docs --check` schlägt fehl, wenn `AGENTS.md` nicht mehr zu den Komponenten passt |
| Rechner | SuperDoc zeigt Änderungen des Agenten sofort an, während er schreibt |

### Deine KI, deine Regeln

SuperDoc bringt keine eigene KI mit und schickt nichts an fremde Server. Im [KI-Assistenten](KI.md) bindest du ein lokales Modell oder deinen Anbieter an. Die KI bekommt gezielte Werkzeuge statt der ganzen Doku und zeigt jede Änderung zuerst als Vergleich, wenn du das willst. Der Schlüssel liegt außerhalb des Doku-Ordners und landet nie in Git.

## Wie sich SuperDoc einordnet

Für Doku gibt es viele gute Werkzeuge, und die meisten Teams nutzen mehrere davon. SuperDoc will nicht alles ersetzen. Es füllt eine bestimmte Lücke: **technische Doku, die nah am Code liegt, gut aussieht und von einer KI gepflegt werden kann.**

| Werkzeugart | Darin ist sie stark | Wo SuperDoc anders ansetzt |
|---|---|---|
| Wikis im Browser | Wissen für die ganze Firma, Rechte, Kommentare, schnelles Teilen | SuperDoc liegt im Repository und ändert sich im selben MR wie der Code. |
| Diagramm-Sprachen in Markdown | Diagramme als Text, weit verbreitet | SuperDoc mischt Diagramme, Kennzahlen und eigenes HTML in einem Format, mit einem Theme und mit Bearbeitung per Maus. |
| Zeichenprogramme für Diagramme | völlige Freiheit bei jeder Form | In SuperDoc ist jedes Diagramm Text, den ein Mensch im Review und ein Agent ohne Hilfe ändern kann. |
| Notiz-Apps mit Markdown-Ordner | persönliches Wissen, Verknüpfungen, viele Erweiterungen | SuperDoc ist auf technische Doku im Team ausgerichtet: Architektur, Abläufe, Datenmodelle. |
| Generatoren für Doku-Webseiten | schöne, schnelle Seiten aus Markdown | SuperDoc ist zuerst ein Editor: schreiben, zeichnen und prüfen an einer Stelle. |

<card title="Gemeinsam statt gegeneinander" tone="erfolg">
Weil alles normale Dateien sind, funktioniert die Doku auch in deinen anderen Werkzeugen. Du liest sie in VS Code, Obsidian oder GitLab, und SuperDoc ist nur die bequemere Ansicht darauf.
</card>

## Passt SuperDoc zu dir?

<columns>
  <card title="Passt gut, wenn …" tone="erfolg">
  <ul>
    <li>deine Doku im Git-Repository liegen soll,</li>
    <li>Agenten einen großen Teil deines Codes schreiben,</li>
    <li>du Architektur, Abläufe und Datenmodelle zeigen willst, nicht nur beschreiben,</li>
    <li>alle Seiten gleich aussehen sollen, egal wer sie schreibt,</li>
    <li>du lieber tippst als klickst.</li>
  </ul>
  </card>
  <card title="Eher nicht, wenn …">
  <ul>
    <li>du Besprechungsnotizen oder ein Team-Handbuch suchst – dafür ist ein Wiki gemacht,</li>
    <li>mehrere Leute gleichzeitig in derselben Seite schreiben sollen,</li>
    <li>du frei zeichnen willst, ohne Text als Quelle.</li>
  </ul>
  </card>
</columns>

## Loslegen

Am schnellsten überzeugst du dich selbst: Lies den [Einstieg](Einstieg.md), bau ein Diagramm aus den [Darstellungen](Darstellungen.md) nach und lass danach deine eigene KI eine Seite schreiben (siehe [KI](KI.md)). Wie du SuperDoc in einem eigenen Projekt startest, steht unter [Befehl](Befehl.md).
