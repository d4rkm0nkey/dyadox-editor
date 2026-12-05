# Dyadox-Plugin für Claude Code

Damit schreibt Claude Dyadox-Doku ohne Hilfe richtig: Es kennt Format und Komponenten, jede Änderung wird sofort geprüft, und Fehler gehen direkt an Claude zurück.

## Installieren

```text
/plugin marketplace add <pfad-oder-git-url-des-dyadox-repos>
/plugin install dyadox@dyadox
```

Voraussetzung ist der Befehl `dyadox` (Node.js ab 20): `npm install -g dyadox` oder das Paket `dyadox-x.y.z.tgz`.

## Inhalt

| Teil | Zweck |
|---|---|
| Skill `dyadox` | Format, Arbeitsweise und Regeln. Lädt, sobald Claude in einer Dyadox-Doku arbeitet. |
| Hook nach jeder Änderung | `dyadox check <datei> --json --if-doc` nach `Write`/`Edit` von `.md`, `.viz`, `.plugin.yaml`. Fehler und Warnungen gehen an Claude zurück; Dateien außerhalb einer Dyadox-Doku bleiben unberührt. |
| `/dyadox:init` | Dyadox im Repo einrichten (`dyadox init`). |
| `/dyadox:neue-komponente` | Neuen Diagrammtyp nach den Regeln anlegen und prüfen. |
| `/dyadox:doku-aus-code` | Architektur- und Betriebsseiten mit Diagrammen aus dem Code schreiben. |
| `/dyadox:aktualisieren` | Doku an Code-Änderungen seit dem Ziel-Branch anpassen. |
| `/dyadox:entscheidung` | Architekturentscheidung (ADR) aus der Vorlage anlegen und mit Kontext aus Gespräch und Code füllen. |

Die Logik steckt im Befehl `dyadox`, das Plugin enthält nur Anleitung, Hook und Befehle. Andere Agenten (Codex, Cursor, Copilot) nutzen dieselbe `AGENTS.md` und dieselben Befehle.
