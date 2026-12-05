---
description: Architektur- und Betriebsdoku mit Diagrammen aus dem Code dieses Repos schreiben oder ergänzen
argument-hint: "[Bereich oder Frage, z. B. „Retouren-Service“]"
allowed-tools: Bash(superdoc:*), Bash(git log:*), Bash(git ls-files:*), Read, Write, Edit, Glob, Grep
---

Schreibe oder ergänze die SuperDoc-Doku dieses Repos aus dem Code. Schwerpunkt: $ARGUMENTS

**Grundsatz: Fakten aus dem Code, nicht aus der Vorstellung.** Jede Aussage über Systeme, Schnittstellen, Tabellen und Abläufe muss sich im Code, in der Konfiguration oder im Schema belegen lassen. Was du nicht belegen kannst, schreibst du als offene Frage auf, nicht als Tatsache.

1. **Lage klären:** Doku-Ordner finden (meist `docs/` mit `AGENTS.md`). Fehlt er, `/superdoc:init` vorschlagen und aufhören. `AGENTS.md` lesen. Vorhandene Seiten ansehen: ergänzen statt doppelt schreiben.
2. **Code lesen:** Einstiegspunkte, Konfiguration (Ports, Queues, Datenbanken, externe URLs), Schnittstellen (Controller, OpenAPI, Nachrichten), Datenmodell (Migrationen, Entities), Deployment (Dockerfile, Compose, Helm, CI).
3. **Seiten planen** (dem Nutzer kurz zeigen, bevor du viel schreibst):
   - `Architektur.md`: Systemkontext (`c4-context`), Bausteine (`c4-container`), wichtige Entscheidungen.
   - `Architektur/datenmodell.viz`: `erd` aus Migrationen oder Entities.
   - `Ablaeufe.md`: zwei bis vier Kernabläufe als `sequence` oder `flow`.
   - `Betrieb.md`: Deployment (`deployment`), Konfiguration als Tabelle, Überwachung, typische Störungen.
4. **Schreiben:** kurze Absätze, ein Absatz pro Zeile, Diagramme klein halten (höchstens etwa 12 Elemente, sonst aufteilen). Code mit `<code-file src lines>` einbinden statt kopieren.
5. **Prüfen:** Der Hook prüft jede Datei. Am Ende `superdoc check <doku-ordner>` ohne Fehler.
6. **Melden:** welche Seiten neu oder geändert sind, welche Fragen offen bleiben. Hinweis an den Nutzer, die Diagramme in der App (`superdoc`) anzusehen und Positionen bei Bedarf per Ziehen zu ordnen.
