---
name: superdoc
description: Doku im SuperDoc-Format schreiben und ändern (Markdown mit Diagramm-Komponenten wie <c4-context>, <flow>, <sequence>, .viz-Dateien, Diagrammtypen in components/*.plugin.yaml). Verwenden, sobald in einem Ordner mit components/*.plugin.yaml, .superdoc/ oder einer AGENTS.md mit „superdoc:begin“ Seiten, Diagramme oder Diagrammtypen geschrieben oder geändert werden, oder wenn der Nutzer SuperDoc erwähnt.
---

# Doku mit SuperDoc

SuperDoc-Doku ist Markdown, in das Diagramme als Tags eingebettet sind. Der Inhalt eines Tags ist eine kurze Textbeschreibung, keine Darstellung. Das Aussehen kommt aus Theme und Diagrammtyp, deshalb sieht alles einheitlich aus.

## Zuerst lesen

1. `AGENTS.md` im Doku-Ordner: Regeln und **alle verfügbaren Komponenten** mit Attributen, Schreibweise und Beispiel. Nur diese Tags verwenden.
2. Fehlt die Datei: `superdoc docs --stdout <doku-ordner>` liefert denselben Inhalt.
3. Eine vorhandene Seite in der Nähe ansehen, um Ton und Aufbau zu übernehmen.

## Ablauf

1. **Passenden Typ wählen.** Kontext eines Systems: `c4-context`. Bausteine darin: `c4-container`, `c4-component`. Ablauf mit Entscheidungen: `flow`. Wer ruft wen in welcher Reihenfolge: `sequence`. Daten: `erd` oder `classes`. Zahlen: `kpi`, `bars`. Planung: `timeline`. Im Zweifel `useWhen` in `AGENTS.md` lesen.
2. **Schreiben.** Kleine Diagramme direkt in die Seite, größere als `X/name.viz` neben der Seite `X.md`, eingebettet mit `![Titel](X/name.viz)`.
3. **Prüfen.** Nach jeder Änderung prüft ein Hook die Datei automatisch und meldet Fehler mit Zeile und Vorschlag. Alle Fehler und Warnungen beheben, bevor du weitermachst. Ohne Hook selbst ausführen: `superdoc check <datei> --json`.
4. **Ansehen.** Nach jedem neuen oder geänderten Diagramm `superdoc render <datei>` (eine `.viz` oder mit `--block n` die n-te Darstellung einer Seite) ausführen und das PNG ansehen. Die Befunde darunter nennen, was auf dem Bild leicht übersehen wird: Überlappung, abgeschnittener Text, zu breit, zu wenig Kontrast. Überlappungen und Abgeschnittenes beheben (kürzere Namen und Beschriftungen, andere Gruppierung, `direction`). „Zu breit“ und Kontrast im Theme nur melden, nicht mit Farben in der Seite umgehen. Findet `render` keinen Browser, diesen Schritt auslassen und das dem Nutzer sagen.
5. **Für den Menschen zusammenfassen.** Wurden Diagramme geändert, vor dem Fertigmelden `superdoc diff <doku-ordner>` ausführen. Die Ausgabe nennt je Diagramm neue, entfernte und geänderte Elemente. Prüfe, dass nur gewollte Änderungen darin stehen, und nenne dem Nutzer den Pfad zu `.superdoc/diff/report.md` (Vorher-nachher-Bilder). Hast du Code geändert, zeigt `superdoc drift <doku-ordner>`, welche Seiten dazu gehören und noch nicht angepasst sind; `--fix` zieht verrutschte `lines="…"` nach.
6. **Ganze Doku prüfen**, bevor du fertig meldest: `superdoc check <doku-ordner>`. Umbenannte oder verschobene Seiten brechen sonst Links auf anderen Seiten.

## Regeln, die oft vergessen werden

- **Ein Absatz = eine Zeile.** Keine harten Umbrüche in Fließtext, Listenpunkten und Zitaten. Codeblöcke, Tabellen und Diagramm-Inhalte bleiben zeilenweise.
- **Keine Farben und keine Inline-Styles** in Seiten. Wer Hervorhebung braucht, nutzt Arten in Klammern (`Name [extern]`) aus dem Diagrammtyp.
- **Gleicher Name = gleiches Element.** Für zwei Elemente mit gleichem Namen: `k1 = Kundin [person]`, dann `$k1 -> …`.
- **Code einbinden statt kopieren:** `<code-file src="../src/Datei.cs" lines="40-72"></code-file>`. Pfade sind relativ zur Seite.
- **Seiten und Ordner:** Unterseiten von `X.md` liegen in `X/`. Ein Ordner ohne gleichnamige Seite ist unüblich.
- **Links relativ** zur aktuellen Datei, Anker sind die Überschriften in Kleinbuchstaben mit Bindestrichen.

## Neue Seiten aus Vorlagen

Gibt es `templates/` im Doku-Ordner, neue Seiten dieser Art mit `superdoc new <vorlage> "Titel"` anlegen, nicht von Hand: Nummer, Datum und Gerüst stimmen dann. Die Vorlagen stehen im Abschnitt „Vorlagen“ der `AGENTS.md`. Für Entscheidungen (ADRs) gibt es `/superdoc:entscheidung`. Angenommene Entscheidungen nicht umschreiben, sondern mit `--supersedes` durch eine neue ablösen.

## Neuer Diagrammtyp

Nur wenn kein vorhandener Typ passt: `/superdoc:neue-komponente`. Danach `superdoc docs`, damit `AGENTS.md` den Typ kennt.

## Was du nicht tust

- Keine Mermaid-, PlantUML- oder D2-Blöcke. SuperDoc zeichnet alles selbst. Vorhandene Mermaid-Blöcke meldet `superdoc check`; `superdoc convert <datei> --write` wandelt `flowchart` in `<flow>` um, andere Mermaid-Typen von Hand in den genannten SuperDoc-Typ übertragen.
- Keine Koordinaten in die Kurzschreibweise schreiben. Positionen setzt der Mensch per Ziehen in der App, sie liegen in `layout.json`.
- `AGENTS.md` zwischen den Markierungen `superdoc:begin` und `superdoc:end` nicht von Hand ändern.
