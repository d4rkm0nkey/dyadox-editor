---
description: Neuen Diagrammtyp für SuperDoc anlegen (components/<name>.plugin.yaml) und prüfen
argument-hint: "<was der Typ darstellen soll>"
allowed-tools: Bash(superdoc:*), Read, Write, Edit, Glob
---

Lege einen neuen Diagrammtyp für SuperDoc an: $ARGUMENTS

1. **Erst prüfen, ob es schon passt.** Lies `AGENTS.md` im Doku-Ordner. Wenn ein vorhandener Typ mit Arten (`[tag]`) oder Attributen reicht, schlage das vor und lege nichts an.
2. **Art wählen:**
   - Kästen und Pfeile (Elemente, Verbindungen, Gruppen): Graph-Typ, nur Beschreibung, kein Code.
   - Einzelner Baustein mit Attributen und HTML-Vorlage (Kennzahl, Karte): `kind: baustein`.
3. **Vorlage nehmen:** Suche in `components/` den ähnlichsten Typ und kopiere seinen Aufbau. Felder bei Graph-Typen: `name`, `title`, `icon`, `description`, `useWhen`, `direction`, `layout`, `members`, `node`, `tags` (Arten mit `label`, `color`, `shape`, `kind`, `badge`, `html`), `arrows`, `template`, `syntax`, `css`.
4. **Regeln:**
   - `name` nur Kleinbuchstaben, Ziffern, Bindestrich, eindeutig über alle Unterordner.
   - Farben nur als Theme-Namen (`primary`, `system`, `person`, `external`, `success`, `warning`, `danger`, `surface`, `plain`) oder im CSS als `var(--doc-…)`. Keine festen Farben.
   - `useWhen` in einem Satz: wann nimmt man diesen Typ statt eines anderen?
   - `template` ist ein kleines, realistisches Beispiel, das alle Arten und Pfeile zeigt.
5. **Ablegen** unter `components/<kategorie>/<name>.plugin.yaml`, die Kategorie wie bei ähnlichen Typen.
6. **Prüfen:** Der Hook meldet Fehler in der Datei. Dann `superdoc docs` ausführen, damit `AGENTS.md` den Typ kennt, und `superdoc check` für die ganze Doku.
   Das `template` als Abnahme zeichnen: in eine Datei `.superdoc/probe.viz` legen, `superdoc render .superdoc/probe.viz` und `--theme dark` ausführen, beide Bilder ansehen und die Befunde beheben. Die Datei danach löschen.
7. **Zeigen:** Gibt es eine Galerie- oder Übersichtsseite mit allen Typen, füge dort einen Abschnitt mit dem Beispiel hinzu. Sag dem Nutzer, dass er den Typ in der App unter „＋ Diagramm“ findet.
