# Veröffentlichen

Eine Pipeline schickt den Doku-Ordner eines Repos. Der Server ersetzt den Stand des Repo-Space **als Ganzes**. Was im Repo gelöscht wurde, verschwindet auch im Server.

![Ablauf](Veroeffentlichen/ablauf.viz)

## Prüfungen in Reihenfolge

![Prüfungen](Veroeffentlichen/pruefungen.viz)

*Alle Prüfungen laufen, bevor etwas am Space geändert wird. Ein abgelehntes Paket hinterlässt nur einen Eintrag in `Publications` mit Status `Rejected` und dem Grund.*

## Regeln

| Regel | Umsetzung |
|---|---|
| Ein Veröffentlichen je Space zur selben Zeit | `SELECT … FOR UPDATE` auf die Space-Zeile. Ein zweiter Upload wartet (`lock_timeout` 30 s), dann 409 `busy`. |
| Älterer Commit nach neuerem (Pipelines überholen sich) | `source.committedAt` älter als der letzte veröffentlichte Stand auf demselben Branch → 409 `outdated`, nichts geschrieben |
| Gleicher Commit zweimal | `Unchanged`, kein neuer Änderungssatz |
| Repo-Space gibt es noch nicht | wird **nicht** automatisch angelegt. Ein Admin legt den Space an und erzeugt das Token. So kann ein Repo keinen Space „besetzen“. |
| Vorschau | `preview` gesetzt → Space `slug~ref` anlegen oder ersetzen, Rechte vom Basis-Space |
| Links in andere Spaces | prüft der Server nicht beim Veröffentlichen (er dürfte dem Token nicht verraten, was es gibt). Kaputte Links zeigt der Index später an. |

## Was die Pipeline sieht

```text
$ superdoc publish docs/ --server https://superdoc.firma.de --token $SUPERDOC_TOKEN
✔ 37 Dateien geprüft, keine kaputten Links
✔ Paket 412 kB hochgeladen
✔ retoure-api veröffentlicht: 2 neu, 5 geändert, 0 gelöscht
⚠ Gruppe 'team-simz' aus superdoc.yml gibt es nicht.
→ https://superdoc.firma.de/s/retoure-api
```
