---
description: SuperDoc in diesem Repo einrichten (Doku-Ordner, Diagrammtypen, Theme, AGENTS.md)
argument-hint: "[ordner, Standard: docs/]"
allowed-tools: Bash(superdoc:*), Bash(git status:*), Read
---

Richte SuperDoc in diesem Repo ein.

1. Prüfe mit `superdoc --version`, ob der Befehl installiert ist. Wenn nicht: sag dem Nutzer, dass er `npm install -g superdoc` (oder das Paket `superdoc-x.y.z.tgz`) installieren soll, und hör hier auf.
2. Führe `superdoc init $ARGUMENTS` aus. Der Befehl legt nur an, was fehlt, und überschreibt nichts.
3. Lies die erzeugte `AGENTS.md` kurz an, damit du die verfügbaren Komponenten kennst.
4. Falls es im Repo-Root schon eine `CLAUDE.md` oder `AGENTS.md` gibt: schlage vor, dort einen Satz zu ergänzen, dass die Doku in `<ordner>/` liegt und dort eine eigene Anleitung hat. Ändere die Datei nur, wenn der Nutzer zustimmt.
5. Melde in zwei, drei Sätzen, was angelegt wurde, und nenne die nächsten Schritte: `superdoc` öffnet die Doku im Browser, `/superdoc:doku-aus-code` schreibt erste Seiten aus dem Code, und für die Pipeline gibt es Vorlagen (`superdoc check --format gitlab`).
