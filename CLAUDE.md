# Dyadox – Hinweise für Claude

## Markdown schreiben

- **Keine harten Zeilenumbrüche im Fließtext.** Jeder Absatz, jeder Listenpunkt und jedes Zitat steht in genau einer Zeile, egal wie lang. Der Umbruch passiert durch die Seitenbreite im Editor, nicht durch ein Zeichen im Text. Nicht nach etwa 80 oder 100 Zeichen umbrechen, auch wenn ältere Dateien so aussehen.
- Zeilenweise bleiben, was zeilenweise gemeint ist: Codeblöcke, Tabellen, Diagramm-Kurzschreibweise in Komponenten-Tags (`<flow>`, `<c4-context>` …), YAML und Listen.
- Nach jeder Änderung an einer Doku `node app/dist-cli/dyadox.mjs check <ordner>` ausführen (oder `dyadox check`, wenn verlinkt). Die Warnung „Zeilenumbruch mitten im Satz“ zeigt vergessene Umbrüche.

## Oberfläche gestalten

- Editor, Hub und Webseite folgen denselben Regeln; ausführlich stehen sie in `docs/34-gestaltung.md` (der Ordner `docs/` liegt nur lokal, nicht im Repo). Nur Radien 6, 8, 12 und 16 px; Pillen nur für Menschen; Markierungen als Balken; Farben nur über die `--ui-*`-Variablen in `app/src/theme/app.css`.
- Die Dyadox-Schrift nie im Inhalt einer Doku und nie unter 32 px. Inhalt folgt dem Theme (`theme-default.css`), nicht diesen Regeln.

## Code schreiben

- **Alles im Code ist Englisch:** Kommentare, Bezeichner, Testnamen, Meldungen für Entwickler. Deutsch steht nur in den Sprachdateien unter `app/src/core/i18n/`.
- **Texte für Nutzer** nie fest in den Code schreiben, sondern in den Katalog des Bereichs (`app/src/core/i18n/messages/<bereich>.ts`, Englisch und Deutsch) und mit `t('<bereich>.<key>')` holen. In Dateien, die auch in CLI, Server oder Tests laufen, `t()` nicht auf oberster Modulebene aufrufen.
- **Texte nur für KI-Modelle** (Prompts, Werkzeugausgaben) fest auf Englisch, nicht über `t()`.
- **Doku-Sprache statt fester Locale:** Zahlen, Daten, Sortierung und `lang` über `app/src/core/i18n/docLang.ts` (`docLang()`, `formatNumber`, `formatDate`, `compareText`). Inhalte, die in die Doku geschrieben werden, richten sich nach der Doku-Sprache, Bedientexte nach der UI-Sprache.
- **Schlüsselwörter im Format** (Status, Monatsnamen, Zeilenarten) haben eine englische Hauptform und deutsche Aliasse in `app/src/core/i18n/keywords.ts`. Parser verstehen immer alle Formen.
- Nach Änderungen am Code `npx tsx tests/i18n.test.ts` im Ordner `app/` ausführen: Er meldet deutsche Texte im Code und Fehler in den Katalogen. Konzept: `docs/24-internationalisierung.md` (nur lokal).
