---
description: Doku an Code-Änderungen anpassen (seit Ziel-Branch oder angegebenem Stand)
argument-hint: "[git-ref, Standard: origin/main]"
allowed-tools: Bash(superdoc:*), Bash(git diff:*), Bash(git log:*), Bash(git merge-base:*), Read, Write, Edit, Glob, Grep
---

Bring die SuperDoc-Doku auf den Stand des Codes. Vergleichsstand: $ARGUMENTS (leer = `origin/main`).

Das ist der Kern von „die KI pflegt die Doku im selben MR wie den Code“.

1. **Änderungen sammeln:** `git diff --stat $(git merge-base <ref> HEAD)` und für die relevanten Dateien den Diff lesen. Reine Formatierung, Tests und Abhängigkeits-Updates ignorieren.
2. **Betroffene Seiten finden:**
   - `superdoc drift <doku-ordner> --base <ref>` listet Seiten, die geänderte Dateien per `<code-file>`, Link oder `covers:` im Seitenkopf abdecken und im MR noch nicht angepasst wurden. Verrutschte Zeilenbereiche (`lines="…"`) korrigiert `--fix` selbst; bei „Code im Bereich geändert“ den Text prüfen.
   - Zusätzlich nach Dateinamen suchen: nicht jede Seite verweist ausdrücklich auf ihren Code.
   - Seiten zu den betroffenen Themen: neue oder geänderte Endpunkte, Nachrichten, Tabellen, Konfiguration, externe Systeme, Deployment.
   - `superdoc check <doku-ordner> --changed --base <ref>` zeigt Verweise, die durch Umbenennen oder Löschen kaputt sind.
3. **Ändern:** nur, was sich durch den Code wirklich geändert hat. Diagramme minimal anpassen (Element ergänzen, Pfeil umhängen), nicht neu schreiben, damit Positionen aus `layout.json` erhalten bleiben. Ein Absatz pro Zeile.
4. **Nichts erfinden:** Ist unklar, ob eine Änderung fachlich gewollt ist, als Frage an den Nutzer notieren statt in die Doku schreiben.
5. **Prüfen:** `superdoc check <doku-ordner>` ohne Fehler.
6. **Diagramm-Änderungen gegenprüfen:** `superdoc diff <doku-ordner> --base <ref>`. Jede gemeldete Änderung muss zu einer Code-Änderung passen. Steht dort etwas, das du nicht beabsichtigt hast, korrigieren.
7. **Melden:** `superdoc drift` noch einmal laufen lassen: angepasste Seiten verschwinden aus der Liste, was übrig bleibt, ist bewusst offen. Dann die Liste „Code-Änderung → angepasste Seite“, was bewusst nicht angepasst wurde (mit Grund), und der Pfad zu `.superdoc/diff/report.md`.
