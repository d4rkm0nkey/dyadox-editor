# Dyadox selbst bauen

Fehler und Ideen sind als [Issue](https://github.com/d4rkm0nkey/dyadox-editor/issues/new/choose) willkommen, Pull Requests von außen nimmt Dyadox nicht an. Warum, steht in der [CONTRIBUTING.md](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/CONTRIBUTING.md) des Repos. Diese Anleitung ist für alle, die den Code verstehen, selbst bauen oder in einer eigenen Fassung ändern wollen.

Anleitung für Nutzer: [README.de.md](README.de.md). Hier steht, wie man Dyadox selbst baut, testet und erweitert.

## Starten

```bash
npm install
npm run dev                          # öffnet ../examples/de/beispiel-doku auf http://localhost:5180
DOCS=/pfad/zur/doku npm run dev      # eigenen Doku-Ordner öffnen
npm run beispiel:reset               # Beispiel-Doku auf den Ausgangszustand zurücksetzen
npm run dev:en                       # englische Beispiel-Doku (examples/en/example-docs)
npm run dev:handbuch                 # Handbuch-Wiki (fixtures/handbuch) direkt bearbeiten
npm run dev:handbook                 # englisches Handbuch (fixtures/handbook-en) direkt bearbeiten
npm test                             # alle Tests (einige brauchen ein Chromium, sonst übersprungen)
npm test -- graph layout             # nur einzelne Testdateien (tests/graph.test.ts, tests/layout.test.ts)
npm run test:all                     # alle Tests und zusätzlich die Barrierefreiheit (tests/a11y.test.ts)
npm run typecheck
npm run lint                         # ESLint (Regeln: eslint.config.js); läuft auch in npm test mit
```

Als Befehl `dyadox` aus dem Quellcode:

```bash
npm run build && npm link            # Frontend + CLI bauen, Befehl `dyadox` anlegen
```

Alle Pakete stehen unter `devDependencies`: Das Frontend liegt gebaut in `dist/`, das CLI bündelt esbuild in `dist-cli/dyadox.mjs` und Mermaids Parser daneben in `dist-cli/mermaid.mjs` (nur Node-Module bleiben offen). Das veröffentlichte Paket braucht deshalb keine `dependencies`.

Mermaid steht mit genauer Version in `package.json`, weil `src/core/mermaidTheme.ts` die Farben seiner Zeichnungen auf unsere Theme-Variablen umsetzt. Nach einem Update `npm test -- mermaid` laufen lassen: Der Test zeichnet alle Typen und meldet Farben, die nicht aus dem Theme kommen.

Paket zum Weitergeben, ohne zu veröffentlichen:

```bash
npm run paket                        # baut alles und erzeugt dyadox-x.y.z.tgz
npm install -g ./dyadox-x.y.z.tgz  # beim Empfänger (Node.js ab 20)
```

`npm test` deckt auch die Teile mit Browser ab (`render`, `diff`, `build`, Vertrauen pro Ordner). Dafür braucht es ein Chromium (siehe README) und das gebaute Frontend (`npm run build`).

Die Testdateien laufen parallel, jede in einem eigenen Prozess (`scripts/test.mjs`); jede Datei `tests/*.test.ts` läuft automatisch mit. `DYADOX_TEST_JOBS` legt fest, wie viele gleichzeitig laufen (Vorgabe: die Hälfte der Kerne, höchstens 6). Ein vollständiger Lauf wartet, solange auf dem Rechner schon zwei vollständige Läufe unterwegs sind, etwa aus anderen Arbeitskopien; `DYADOX_TEST_RUNS` ändert diese Zahl. Die Browser-Tests prüfen das gebaute Frontend: Nach Änderungen am Code erst `npm run build`, sonst testen sie den alten Stand.

Eine Testdatei, die ohne Browser oder Build nicht laufen konnte, zählt als übersprungen, nicht als bestanden; am Ende steht, wie viele es waren. Mit `DYADOX_TEST_NO_SKIP=1` ist das ein Fehler, so läuft es in der Pipeline.

## Aufbau

```
server/docsApi.ts         Dateizugriff (REST + Änderungs-Events), als Handler und als Vite-Plugin
server/prefsApi.ts        Einstellungen und Zustand als Dateien (server/prefs.ts)
server/requests.ts        was die Handler ablehnen, damit eine Doku das Vertrauen nicht umgeht (Formulare, HTML- und SVG-Dateien)
server/daemon.ts          eigenständiger Server für alle Projekte unter /p/<id>/, Anmeldung per Ticket und Cookie
server/cli.ts             Befehl `dyadox`: Projekt finden, Hintergrundprozess starten, App-Fenster öffnen
server/check.ts           `dyadox check` (Komponenten: checkComponents.ts, Formate: report.ts, --changed: changed.ts)
server/agentDocs.ts       `dyadox docs`: AGENTS.md aus components/ (init.ts: `dyadox init`)
server/render.ts          `dyadox render`: Lese-Server + Browser über DevTools-Pipe (cdp.ts, browser.ts)
server/diff.ts            `dyadox diff`: Diagramme vorher/nachher vergleichen (git archive), Bericht mit Bildern
server/drift.ts           `dyadox drift`: Verweise auf Code gegen git diff -U0 prüfen, Zeilenbereiche nachführen
server/build.ts           `dyadox build`: Seiten im Render-Modus exportieren (Declarative Shadow DOM), Navigation, llms.txt
src/renderMode.ts         Render-Modus des Frontends (?render=<datei>): zeichnen, warten, Layout-Befunde messen, statischer Export
src/core/scan.ts          Scanner: Plugin-Tags, HTML-Blöcke, <part>, Positionen im Text
src/core/render.ts        Markdown + HTML + Plugins → DOM, <sd-viz>, Plugin-Elemente
src/core/trust.ts         Vertrauen pro Doku-Ordner: ohne Freigabe keine Skripte, HTML bereinigt
src/core/store.ts         Dateien, verzögertes Speichern, mitwandernde Textbereiche, Link-Index, layout.json
src/core/tree.ts          Baum: X.md + X/ → ein Eintrag
src/core/ops.ts           Umbenennen/Verschieben mit Link-Anpassung, Löschen, Auslagern
src/core/codeInfo.ts      Codeblöcke: Info-String (title, {3-5}, lines, collapse, diff) und Fenced Code finden
src/core/media.ts         Bilder und Anhänge: Dateinamen, Breite ("=400"), Dubletten, GPS aus JPEGs entfernen, Markup (Editor: src/editors/media.ts)
src/core/codeHighlight.ts Hervorhebung je Sprache (language-data, lazy) für Editor und gerendertes HTML
src/core/ready.ts         wann gerenderter Inhalt fertig gezeichnet ist (whenRendered: Diagramm-Layout, Einbettungen, Bilder)
src/core/printDoc.ts      Druck: Seitenliste eines Teilbaums, Anker, Querverweise, Überschriften-Stufung (rein funktional)
src/ui/print.ts           Als PDF / Drucken: Druckansicht im versteckten iframe, Deckblatt, Inhaltsverzeichnis, Querformat
src/plugins/graph/        Graph-Basis: Kurzschreibweise (model), minimale Textänderungen (edit), ELK-Layout + Zeichnen (draw), Beschreibung → Plugin (plugins)
                          Zeichnen aufgeteilt: drawGraph (draw), ELK-Optionen und Layout (elk), Linien (edges), Formen und Pfeilspitzen (look), Legende (legend), Text für Screenreader (describe), Styles (css), gemeinsame Typen (drawTypes)
src/plugins/examples/     mitgelieferte Diagrammtypen als *.plugin.yaml (gleich denen in fixtures/handbuch/components/; fixtures/handbook-en/components/ ist eine Kopie)
src/core/components.ts    lädt Diagrammtypen (mitgeliefert + components/ der Doku), live
src/core/commands/         Befehle zur Laufzeit: Registry, Belegungen, Bereiche, Tasten-Verteiler, Overlays (Übersicht in index.ts; Definitionen: core/commandDefs.ts)
src/plugins/basic.ts      Kennzahl, Karte, Spalten, Board
src/plugins/codeFile.ts   <code-file src lines>: Code aus dem Repo einbinden (Server: /api/code-file, nur lesend)
src/editors/              Live Preview, HTML-Editor, Graph-, Board-, Eigenschaften-Editor
src/editors/arrowSelect.ts Auswahl per Pfeiltaste (mit Shift erweitern), gemeinsam für Graph, Board und Zeitachse
src/core/pointerDrag.ts   Ziehen: Zeiger bis zum Loslassen verfolgen, Abbruch durch das System (pointercancel) sauber beenden
src/core/uiHost.ts        was Diagrammtypen von der Oberfläche brauchen (Icons, Vollbild); ui/uiHost.ts füllt es beim Start. core/ und plugins/ importieren nie aus ui/ oder editors/ (ESLint prüft das)
src/composables/          usePointerDrag (Ziehen endet mit der Komponente), useEventListener (Listener, solange die Komponente steht)
src/ui/                   App, Baum, Dialoge, Editor-Stapel (Brotkrumen)
src/ui/app/               Rahmen der App: Seitenleiste (useSidebar), Adresse und Links (useNavigation), Brotkrumen (useBreadcrumbs)
fixtures/beispiel-doku    Ausgangszustand der Beispiel-Doku
fixtures/handbuch         Handbuch-Wiki, kommt ins Paket (`dyadox handbuch`, `dyadox init`)
fixtures/handbook-en      englisches Handbuch, kommt ins Paket (`dyadox handbook` bei englischer UI-Sprache)
ci/                       CI-Vorlagen und pre-commit, kommen ins Paket
```

## Neue Diagrammtypen

**Graph-Diagramme** (Kästen, Pfeile, Gruppen) sind Beschreibungsdateien, kein Code: `components/<name>.plugin.yaml` im Doku-Ordner. Die App lädt sie beim Start und bei jeder Änderung, der Typ bekommt Graph-Editor, Autovervollständigung, Spickzettel und Auswahl-Dialog automatisch. Die mitgelieferten Typen liegen im selben Format in `src/plugins/examples/`. Wer dort etwas ändert, ändert es auch in `fixtures/handbuch/components/`. Felder: siehe „Felder-Hilfe“ in der Werkstatt oder `GraphSpec` in `src/plugins/graph/spec.ts`.

**Andere Darstellungen** (Kennzahl, Karte, Board …) sind Code: `registerPlugin({...})`, siehe `src/plugins/basic.ts`. Code-Plugins aus `components/*.js` der Doku sind der nächste Schritt.

## Oberfläche gestalten

Editor, Dyadox Hub und Webseite folgen denselben Designregeln: Dinge sind Quadrate mit runden Ecken, Markierungen sind Balken, Menschen sind rund, Rahmen und Blatt fließen ineinander. Farben, Radien und Schriften stehen als Variablen in `src/theme/app.css`. Sie gelten für die Bedienung, nicht für den Inhalt einer Doku, der folgt dem Theme.

Bewegung nur über die Variablen `--ui-dur-*` und `--ui-ease-*` in `src/theme/app.css` und die Helfer in `src/ui/motion.ts`. Ein Markierungsbalken in einer Liste oder einem Umschalter kommt von `v-glide-bar` (`glideBar`): ein einziger Balken, der zum aktiven Eintrag gleitet und bei schnellen Folgen springt; die Liste zeichnet dann keinen eigenen Balken (`[data-glide]`). Menüs und Popover erscheinen mit `animation: sd-pop` (von oben) oder `sd-pop-up` (von unten) in `--ui-dur-base`, Dialoge mit `sd-grow` in `--ui-dur-flow`; zum Verschwinden `<Transition name="sd-out">` (Dialoge `sd-out-flow`) mit `@before-leave="leaveInert"`. Was einen Weg zurücklegt und per `transition` bewegt wird, trägt die Klasse `sd-travel`, damit es bei `prefers-reduced-motion` springt. Hinweise auf laufende Arbeit erst nach 200 ms (`useLate`, Klasse `sd-late`), die Stelle nach einem Sprung mit `flashLanded`. Den Inhalt einer neuen Seite nie ein- oder herschieben: Er steht im selben Bild da (`tests/motion.test.ts`).

## Dateiformat

Das Format ist in [FORMAT.de.md](FORMAT.de.md) festgeschrieben, auf Englisch in [FORMAT.md](FORMAT.md). `tests/format.test.ts` liest die Musterdoku `fixtures/format-1/` und vergleicht das Ergebnis mit `tests/format-1.lesart.json`. Schlägt der Test fehl, liest der Code vorhandene Dateien anders als vorher. Das ist ein Formatbruch und braucht eine neue Formatversion. Neue Regeln gehören in beide Fassungen und als Beispiel in die Musterdoku, danach den Soll-Stand mit `UPDATE=1 npx tsx tests/format.test.ts` neu schreiben. Vorhandene Teile der Musterdoku nie ändern.

## Doku schreiben

Hinweise für Markdown stehen in `../CLAUDE.md` (keine harten Zeilenumbrüche im Fließtext). Nach jeder Änderung an einer Doku `node dist-cli/dyadox.mjs check <ordner>` ausführen.
