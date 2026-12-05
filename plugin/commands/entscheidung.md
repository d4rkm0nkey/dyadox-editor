---
description: Architekturentscheidung (ADR) aus der Vorlage anlegen und mit Kontext aus Gespräch und Code füllen
argument-hint: "<Thema der Entscheidung>"
allowed-tools: Bash(superdoc:*), Bash(git log:*), Bash(git diff:*), Read, Write, Edit, Glob, Grep
---

Lege eine Entscheidung zum Thema $ARGUMENTS in der SuperDoc-Doku an.

1. **Vorlage finden:** Im Abschnitt „Vorlagen“ der `AGENTS.md` stehen die Vorlagen mit Namen. Für Entscheidungen meist `entscheidung`. Gibt es keine, mit `superdoc init --templates entscheidung` anlegen und den Nutzer darauf hinweisen.
2. **Bestehende Entscheidungen lesen:** alle Seiten im Zielordner der Vorlage (meist `Entscheidungen/`). Gibt es schon eine zum selben Thema, nicht doppelt anlegen. Ersetzt die neue eine angenommene, wird sie mit `--supersedes` abgelöst. Angenommene Entscheidungen nie umschreiben.
3. **Anlegen:** `superdoc new entscheidung "<kurzer Titel>" --json` (bei Ablösung zusätzlich `--supersedes <pfad der alten Seite>`). Der Titel nennt die Entscheidung, nicht die Frage: „Pulsar statt Kafka“, nicht „Welcher Broker?“. Die Ausgabe nennt den Pfad der neuen Seite.
4. **Füllen:** Kontext, Optionen, Entscheidung und Folgen aus dem Gespräch und dem Code. Konkret werden: welche Dateien, Dienste, Zahlen. Optionen mit Vor- und Nachteilen, auch die verworfenen. Betroffenen Code in `covers:` eintragen (Glob-Muster wie `src/Messaging/**`), dann meldet `superdoc drift`, wenn er sich ändert. Status bleibt `vorgeschlagen`: Angenommen wird im Team, nicht vom Agenten.
5. **Nichts erfinden:** Begründungen, die weder im Gespräch noch im Code stehen, als offene Frage in die Seite schreiben (z. B. „Offen: Warum nicht X?“) und dem Nutzer nennen.
6. **Prüfen:** `superdoc check <doku-ordner>` ohne Fehler. Steht noch ein `{{…}}`-Platzhalter in der Seite, meldet check ihn.
7. **Melden:** Pfad der Seite, abgelöste Seite (falls eine), offene Fragen.
