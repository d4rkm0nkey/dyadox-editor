---
name: dyadox
description: Doku im Dyadox-Format schreiben und ändern (Markdown mit Diagramm-Komponenten wie <c4-context>, <flow>, <sequence>, .viz-Dateien, Diagrammtypen in components/*.plugin.yaml). Verwenden, sobald in einem Ordner mit components/*.plugin.yaml, .dyadox/ oder einer AGENTS.md mit „dyadox:begin“ Seiten, Diagramme oder Diagrammtypen geschrieben oder geändert werden, oder wenn der Nutzer Dyadox erwähnt.
---

# Doku mit Dyadox

Dyadox-Doku ist Markdown, in das Diagramme als Tags eingebettet sind. Der Inhalt eines Tags ist eine kurze Textbeschreibung, keine Darstellung. Das Aussehen kommt aus Theme und Diagrammtyp, deshalb sieht alles einheitlich aus.

## Zuerst lesen

1. `AGENTS.md` im Doku-Ordner: Regeln und **alle verfügbaren Komponenten** mit Attributen, Schreibweise und Beispiel. Nur diese Tags verwenden.
2. Fehlt die Datei: `dyadox docs --stdout <doku-ordner>` liefert denselben Inhalt.
3. Eine vorhandene Seite in der Nähe ansehen, um Ton und Aufbau zu übernehmen.

## Ablauf

1. **Passenden Typ wählen.** Kontext eines Systems: `c4-context`. Bausteine darin: `c4-container`, `c4-component`. Ablauf mit Entscheidungen: `flow`. Wer ruft wen in welcher Reihenfolge: `sequence`. Daten: `erd` oder `classes`. Zahlen: `kpi`, `bars`. Planung: `timeline`. Im Zweifel `useWhen` in `AGENTS.md` lesen.
2. **Schreiben.** Kleine Diagramme direkt in die Seite, größere als `X/name.viz` neben der Seite `X.md`, eingebettet mit `![Titel](X/name.viz)`.
3. **Prüfen.** Nach jeder Änderung prüft ein Hook die Datei automatisch und meldet Fehler mit Zeile und Vorschlag. Alle Fehler und Warnungen beheben, bevor du weitermachst. Ohne Hook selbst ausführen: `dyadox check <datei> --json`.
4. **Ansehen.** Nach jedem neuen oder geänderten Diagramm `dyadox render <datei>` (eine `.viz` oder mit `--block n` die n-te Darstellung einer Seite) ausführen und das PNG ansehen. Die Befunde darunter nennen, was auf dem Bild leicht übersehen wird: Überlappung, abgeschnittener Text, zu breit, zu wenig Kontrast. Überlappungen und Abgeschnittenes beheben (kürzere Namen und Beschriftungen, andere Gruppierung, `direction`). „Zu breit“ und Kontrast im Theme nur melden, nicht mit Farben in der Seite umgehen. Findet `render` keinen Browser, diesen Schritt auslassen und das dem Nutzer sagen.
5. **Für den Menschen zusammenfassen.** Wurden Diagramme geändert, vor dem Fertigmelden `dyadox diff <doku-ordner>` ausführen. Die Ausgabe nennt je Diagramm neue, entfernte und geänderte Elemente. Prüfe, dass nur gewollte Änderungen darin stehen, und nenne dem Nutzer den Pfad zu `.dyadox/diff/report.md` (Vorher-nachher-Bilder). Hast du Code geändert, zeigt `dyadox drift <doku-ordner>`, welche Seiten dazu gehören und noch nicht angepasst sind; `--fix` zieht verrutschte `lines="…"` nach.
6. **Ganze Doku prüfen**, bevor du fertig meldest: `dyadox check <doku-ordner>`. Umbenannte oder verschobene Seiten brechen sonst Links auf anderen Seiten.

## Regeln, die oft vergessen werden

- **Ein Absatz = eine Zeile.** Keine harten Umbrüche in Fließtext, Listenpunkten und Zitaten. Codeblöcke, Tabellen und Diagramm-Inhalte bleiben zeilenweise.
- **Keine Farben und keine Inline-Styles** in Seiten. Wer Hervorhebung braucht, nutzt Arten in Klammern (`Name [extern]`) aus dem Diagrammtyp.
- **Gleicher Name = gleiches Element.** Für zwei Elemente mit gleichem Namen: `k1 = Kundin [person]`, dann `$k1 -> …`.
- **Code einbinden statt kopieren:** `<code-file src="../src/Datei.cs" lines="40-72"></code-file>`. Pfade sind relativ zur Seite.
- **Seiten und Ordner:** Unterseiten von `X.md` liegen in `X/`. Ein Ordner ohne gleichnamige Seite ist unüblich.
- **Links relativ** zur aktuellen Datei, Anker sind die Überschriften in Kleinbuchstaben mit Bindestrichen.

## Neue Seiten aus Vorlagen

Gibt es `templates/` im Doku-Ordner, neue Seiten dieser Art mit `dyadox new <vorlage> "Titel"` anlegen, nicht von Hand: Nummer, Datum und Gerüst stimmen dann. Die Vorlagen stehen im Abschnitt „Vorlagen“ der `AGENTS.md`. Für Entscheidungen (ADRs) gibt es `/dyadox:entscheidung`. Angenommene Entscheidungen nicht umschreiben, sondern mit `--supersedes` durch eine neue ablösen.

## Neuer Diagrammtyp

Nur wenn kein vorhandener Typ passt: `/dyadox:neue-komponente`. Danach `dyadox docs`, damit `AGENTS.md` den Typ kennt.

## Was du nicht tust

- Keine Mermaid-, PlantUML- oder D2-Blöcke. Dyadox zeichnet alles selbst. Vorhandene Mermaid-Blöcke meldet `dyadox check`; `dyadox convert <datei> --write` wandelt `flowchart` in `<flow>` um, andere Mermaid-Typen von Hand in den genannten Dyadox-Typ übertragen.
- Keine Koordinaten in die Kurzschreibweise schreiben. Positionen setzt der Mensch per Ziehen in der App, sie liegen in `layout.json`.
- `AGENTS.md` zwischen den Markierungen `dyadox:begin` und `dyadox:end` nicht von Hand ändern.
