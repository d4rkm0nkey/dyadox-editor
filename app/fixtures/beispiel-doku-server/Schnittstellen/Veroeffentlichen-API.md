# Veröffentlichen

Repos schicken ihre Doku per Pipeline (**Push**). Der Server braucht keinen Zugang zur Git-Plattform. Den Ablauf mit allen Prüfungen zeigt [Abläufe → Veröffentlichen](../Ablaeufe/Veroeffentlichen.md).

## Endpunkte

| # | Methode | Pfad | Anmeldung | Anfrage → Antwort | Schritt |
|---|---|---|---|---|---|
| 42 | POST | `/api/v1/publish` | Veröffentlichungs-Token `sdp_` | `multipart/form-data`: `manifest` (JSON) + `package` (`.tar.gz`) → 200 `PublicationDto` | S5 |
| 43 | GET | `/api/v1/publish/{publicationId}` | Token desselben Space oder Lesen | `PublicationDto` | S5 |
| 44 | DELETE | `/api/v1/previews/{ref}` | Token des Basis-Space | Vorschau `slug~ref` löschen (MR geschlossen) | S10 |
| 45 | GET | `/ci/gitlab.yml` | keine | CI-Vorlage für GitLab, Server-URL schon eingesetzt | S5 |
| 46 | GET | `/ci/github.yml` | keine | Workflow-Schritt für GitHub Actions | S5 |

*Die Nummern zählen die Verwaltungs-API weiter (1–41 dort).*

Das Veröffentlichen läuft **synchron**: Die Pipeline wartet, bis der neue Stand sichtbar ist (typisch unter 2 s). Indizieren und Suche laufen danach im Hintergrund. So meldet die Pipeline echte Fehler, und es braucht kein Abfragen eines Status.

## Manifest

```json
{
  "space": "retoure-api",
  "preview": null,
  "source": {
    "repoUrl": "https://gitlab.firma.de/retoure/retoure-api",
    "commit": "3f9c2e1a8d…",
    "branch": "main",
    "docsPath": "docs",
    "editUrlTemplate": "https://gitlab.firma.de/retoure/retoure-api/-/edit/main/docs/{path}",
    "mergeRequest": null,
    "committedAt": "2027-03-01T09:12:44Z"
  },
  "cli": { "version": "1.4.0" },
  "files": 37,
  "sha256": "c1b7…"
}
```

- `space` muss zum Token passen, sonst **403** und nichts wird geschrieben.
- `preview: "mr-42"` schreibt in den Vorschau-Space `retoure-api~mr-42`. Gibt es ihn nicht, legt der Server ihn an.
- `sha256` ist die Prüfsumme des Pakets. Stimmt sie nicht, **400**.
- `docsPath` und `repoUrl` braucht M9, um aus einem Entwurf einen MR zu bauen.

## Paket

- `tar.gz` mit den Quelldateien, Pfade relativ zum Doku-Ordner.
- Erlaubt: normale Dateien mit erlaubter Endung (siehe [Speicher → Grenzen](../Architektur/Speicher.md#größen-und-grenzen)).
- **Verboten** und mit 400 abgelehnt: Symlinks, Hardlinks, Geräte, absolute Pfade, `..`, Dateien über dem Limit, mehr als 5.000 Einträge, entpackt mehr als 200 MB.
- Gelesen wird mit `System.Formats.Tar.TarReader` **Eintrag für Eintrag im Speicher**, jeder Pfad geht durch `SpacePath`, jeder Inhalt bekommt seinen SHA-256. Nichts wird auf die Platte entpackt. Die Grenze von 200 MB entpackt hält den Speicher klein.

## `superdoc.yml` im Doku-Ordner

```yaml
space: retoure-api            # muss zum Token passen
name: Retoure API             # Anzeigename (optional)
parent: retoure-technik       # Vorschlag: unter welchem Space (optional)
access:                       # Vorschlag: zusätzliche Rollen (optional)
  read: [team-loans]
  edit: [team-loans]           # erlaubt: read, comment, edit. Nie manage.
visibility: restricted        # Vorschlag: internal | restricted (optional)
```

| Feld | Wirkung | Grenze durch `SpacePolicies` |
|---|---|---|
| `space` | Pflicht, muss gleich dem Token-Space sein | – |
| `name` | setzt `Spaces.Name` | – |
| `parent` | hängt den Space um, **nur wenn** die Person, die das Token angelegt hat, am Ziel Verwalten hat | `AllowedParentSlug` |
| `access` | ersetzt alle Zuweisungen mit `Source = Repo` | `AcceptRepoProposals` |
| `visibility` | setzt `Visibility` | `NeverInternal` erzwingt `restricted` |

Unbekannte Gruppen in `access` legt der Server **nicht** an. Er meldet sie als Warnung in der Antwort.

## Antwort

```json
{
  "id": "0193a2ff-…",
  "space": "retoure-api",
  "status": "Published",
  "changeSet": "0193a301-…",
  "changed": { "added": 2, "changed": 5, "removed": 0 },
  "warnings": ["Gruppe 'team-simz' aus superdoc.yml gibt es nicht."],
  "url": "https://superdoc.firma.de/s/retoure-api"
}
```

`status`: `Published`, `Unchanged` (gleicher Stand), `Rejected` (mit `errors[]`, HTTP 400).

## CLI: `superdoc publish`

Die CLI gehört zum Node-Paket von Phase 1 und ist nicht Teil des .NET-Servers. Sie macht vor dem Hochladen alle Prüfungen, die ohne Server gehen, damit Fehler die Pipeline abbrechen:

1. `superdoc.yml` lesen und prüfen.
2. Alle Seiten mit `@superdoc/core` parsen: Syntaxfehler in Komponenten, kaputte Links und Einbettungen innerhalb des Space.
3. Paket bauen (nur erlaubte Endungen, `.gitignore` beachten), Prüfsumme bilden.
4. Hochladen, Antwort ausgeben, bei `Rejected` mit Code 1 enden.

```bash
superdoc publish docs/ \
  --server https://superdoc.firma.de \
  --token "$SUPERDOC_TOKEN" \
  [--preview "mr-$CI_MERGE_REQUEST_IID"]
```

## CI-Vorlagen

```yaml
# GET /ci/gitlab.yml  →  im Projekt: include: - remote: https://superdoc.firma.de/ci/gitlab.yml
superdoc:publish:
  image: node:24-alpine
  stage: deploy
  rules:
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - npx --yes superdoc@1 publish "${SUPERDOC_DOCS:-docs}"
        --server https://superdoc.firma.de
        --token "$SUPERDOC_TOKEN"
        ${CI_MERGE_REQUEST_IID:+--preview "mr-$CI_MERGE_REQUEST_IID"}

superdoc:preview-cleanup:
  image: curlimages/curl
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
      when: manual
  environment: { name: "superdoc/mr-$CI_MERGE_REQUEST_IID", action: stop }
  script:
    - curl -fsS -X DELETE -H "Authorization: Bearer $SUPERDOC_TOKEN"
        "https://superdoc.firma.de/api/v1/previews/mr-$CI_MERGE_REQUEST_IID"
```

Für Kunden **ohne Internet** im CI liefert der Server die CLI auch selbst aus (`/ci/superdoc-cli.tgz`, statische Datei, zählt nicht als Endpunkt).
