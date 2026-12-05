# SuperDoc-Plugin für Claude Code

Damit schreibt Claude SuperDoc-Doku ohne Hilfe richtig: Es kennt Format und Komponenten, jede Änderung wird sofort geprüft, und Fehler gehen direkt an Claude zurück.

## Installieren

```text
/plugin marketplace add <pfad-oder-git-url-des-superdoc-repos>
/plugin install superdoc@superdoc
```

Voraussetzung ist der Befehl `superdoc` (Node.js ab 20): `npm install -g superdoc` oder das Paket `superdoc-x.y.z.tgz`.

## Inhalt

| Teil | Zweck |
|---|---|
| Skill `superdoc` | Format, Arbeitsweise und Regeln. Lädt, sobald Claude in einer SuperDoc-Doku arbeitet. |
| Hook nach jeder Änderung | `superdoc check <datei> --json --if-doc` nach `Write`/`Edit` von `.md`, `.viz`, `.plugin.yaml`. Fehler und Warnungen gehen an Claude zurück; Dateien außerhalb einer SuperDoc-Doku bleiben unberührt. |
| `/superdoc:init` | SuperDoc im Repo einrichten (`superdoc init`). |
| `/superdoc:neue-komponente` | Neuen Diagrammtyp nach den Regeln anlegen und prüfen. |
| `/superdoc:doku-aus-code` | Architektur- und Betriebsseiten mit Diagrammen aus dem Code schreiben. |
| `/superdoc:aktualisieren` | Doku an Code-Änderungen seit dem Ziel-Branch anpassen. |
| `/superdoc:entscheidung` | Architekturentscheidung (ADR) aus der Vorlage anlegen und mit Kontext aus Gespräch und Code füllen. |

Die Logik steckt im Befehl `superdoc`, das Plugin enthält nur Anleitung, Hook und Befehle. Andere Agenten (Codex, Cursor, Copilot) nutzen dieselbe `AGENTS.md` und dieselben Befehle.
