# Verwaltungs-API

Öffentliche, versionierte API unter `/api/v1`. Dieselben Rechte wie in der Oberfläche. Damit lassen sich Spaces und Rechte per Skript oder Terraform verwalten. Die Admin-Oberfläche nutzt dieselben Endpunkte (mit Cookie).

`{id}` nimmt die Space-Id oder den Slug.

## Spaces

| # | Methode | Pfad | Rolle | Anfrage → Antwort | Schritt |
|---|---|---|---|---|---|
| 1 | GET | `/api/v1/spaces?parent=&kind=&archived=` | sichtbar | Liste `SpaceDto` | S3 |
| 2 | POST | `/api/v1/spaces` | Verwalten am Eltern-Space, Systemadmin für Wurzel | `{ slug, name, parent?, visibility, inheritRoles }` → 201 `SpaceDto` | S3 |
| 3 | GET | `/api/v1/spaces/{id}` | Lesen | `SpaceDto` mit `etag` | S3 |
| 4 | PATCH | `/api/v1/spaces/{id}` | Verwalten | `{ name?, visibility?, inheritRoles? }`, `If-Match` | S3 |
| 5 | POST | `/api/v1/spaces/{id}/move?dryRun=true` | Verwalten an Space und Ziel | `{ newParent }` → `AccessDiff` (bei `dryRun`) oder 200 | S4 |
| 6 | POST | `/api/v1/spaces/{id}/archive` | Verwalten | – | S3 |
| 7 | POST | `/api/v1/spaces/{id}/restore` | Verwalten | – | S3 |
| 8 | DELETE | `/api/v1/spaces/{id}` | Systemadmin; Entwurf: Besitzer | nur archivierte Spaces, Vorschauen und Entwürfe. Löscht Dateien, Versionen, Index; Blobs räumt der Aufräum-Job ab. | S3 |
| 9 | GET | `/api/v1/spaces/{id}/policy` | Verwalten | `SpacePolicyDto` | S5 |
| 10 | PUT | `/api/v1/spaces/{id}/policy` | Systemadmin | `{ neverInternal, allowedParent, acceptRepoProposals }` | S5 |
| 11 | GET | `/api/v1/spaces/{id}/export` | Verwalten | `git fast-import`-Strom (`application/octet-stream`, `retoure-technik.fi`): ein Commit je Änderungssatz | S10 |
| 12 | GET | `/api/v1/spaces/{id}/publications` | Lesen | `[{ id, sourceCommit, branch, status, at, files }]` | S5 |

```json
// SpaceDto
{
  "id": "0193a1c2-7d4e-7b1a-9f00-3c2b8e1f4a77",
  "slug": "retoure-technik",
  "name": "Technik",
  "kind": "Server",
  "parent": "retoure",
  "path": ["retoure", "retoure-technik"],
  "visibility": "Restricted",
  "effectiveVisibility": "Restricted",
  "inheritRoles": true,
  "archivedAt": null,
  "lastPublishedAt": null,
  "editUrl": null,
  "myRole": "Edit",
  "etag": "\"rv-17\""
}
```

```json
// AccessDiff (Antwort auf move?dryRun=true)
{
  "gains": [{ "principal": "group:customer-service", "space": "retoure-technik", "from": "None", "to": "Edit" }],
  "losses": [],
  "affectedSpaces": ["retoure-technik", "retoure-api", "retourenportal"]
}
```

## Rollen

| # | Methode | Pfad | Rolle | Anfrage → Antwort | Schritt |
|---|---|---|---|---|---|
| 13 | GET | `/api/v1/spaces/{id}/roles` | Verwalten | `[{ principalType, principalId, principalName, role, source }]` nur dieser Space | S4 |
| 14 | PUT | `/api/v1/spaces/{id}/roles/{principalType}/{principalId}` | Verwalten | `{ role }`. Idempotent, setzt die Admin-Zuweisung. | S4 |
| 15 | DELETE | `/api/v1/spaces/{id}/roles/{principalType}/{principalId}` | Verwalten | entfernt nur die Admin-Zuweisung, Repo-Zuweisungen bleiben | S4 |
| 16 | GET | `/api/v1/spaces/{id}/access` | Verwalten | effektive Rechte: wer sieht was und **warum** (`inheritedFrom`, `viaGroup`, `viaVisibility`) | S4 |

`principalType` ist `user`, `group` oder `everyone` (dann `principalId = -`).

## Personen und Gruppen

| # | Methode | Pfad | Rolle | Anfrage → Antwort | Schritt |
|---|---|---|---|---|---|
| 17 | GET | `/api/v1/users?q=` | Systemadmin, sonst nur Name und Id | Liste | S2 |
| 18 | GET | `/api/v1/users/{id}` | Systemadmin | `UserDto` mit Gruppen und Quelle | S2 |
| 19 | PATCH | `/api/v1/users/{id}` | Systemadmin | `{ isActive?, isSystemAdmin? }` | S2 |
| 20 | GET | `/api/v1/users/{id}/access` | Systemadmin oder selbst | alle sichtbaren Spaces mit Rolle und Grund | S4 |
| 21 | GET | `/api/v1/groups?q=` | angemeldet | Liste `{ id, name, source, memberCount }` | S2 |
| 22 | POST | `/api/v1/groups` | Systemadmin | `{ name }`, Quelle `Api` | S7 |
| 23 | GET | `/api/v1/groups/{id}` | Systemadmin | mit Mitgliedern | S7 |
| 24 | PATCH | `/api/v1/groups/{id}` | Systemadmin | `{ name }` nur für Quelle `Api` | S7 |
| 25 | DELETE | `/api/v1/groups/{id}` | Systemadmin | nur Quelle `Api`; Zuweisungen werden mit gelöscht | S7 |
| 26 | PUT | `/api/v1/groups/{id}/members/{userId}` | Systemadmin | Mitglied mit Quelle `Api` | S7 |
| 27 | DELETE | `/api/v1/groups/{id}/members/{userId}` | Systemadmin | nur Quelle `Api` | S7 |

## Tokens

| # | Methode | Pfad | Rolle | Anfrage → Antwort | Schritt |
|---|---|---|---|---|---|
| 28 | GET | `/api/v1/spaces/{id}/publish-tokens` | Verwalten | `[{ id, name, prefix, createdAt, lastUsedAt, expiresAt }]` | S5 |
| 29 | POST | `/api/v1/spaces/{id}/publish-tokens` | Verwalten | `{ name, expiresAt? }` → `{ token: "sdp_…" }` **nur einmal sichtbar** | S5 |
| 30 | DELETE | `/api/v1/spaces/{id}/publish-tokens/{tokenId}` | Verwalten | widerruft | S5 |
| 31 | GET | `/api/v1/api-tokens` | angemeldet: eigene; Systemadmin: alle | Liste | S7 |
| 32 | POST | `/api/v1/api-tokens` | angemeldet; `kind: scim` nur Systemadmin | `{ name, kind: personal/scim, expiresAt }` → `{ token }` | S7 |
| 33 | DELETE | `/api/v1/api-tokens/{tokenId}` | Besitzer oder Systemadmin | widerruft | S7 |

Ein persönliches API-Token (`sda_`) handelt **mit den Rechten der Person**. Wird sie deaktiviert, ist das Token wirkungslos.

## System

| # | Methode | Pfad | Rolle | Anfrage → Antwort | Schritt |
|---|---|---|---|---|---|
| 34 | GET | `/api/v1/audit?from=&to=&actor=&target=&action=` | Systemadmin | Seiten von `AuditEntry` | S7 |
| 35 | GET | `/api/v1/license` | Systemadmin | `{ customer, edition, maxEditors, activeEditors, validUntil, features[], state }` | S8 |
| 36 | PUT | `/api/v1/license` | Systemadmin | Lizenzdatei (JSON) → geprüft und gespeichert, sonst 400 | S8 |
| 37 | GET | `/api/v1/system/info` | Systemadmin | Version, Laufzeit, Datenbankgröße, Anzahl Spaces/Seiten/Blobs, offene Outbox-Einträge, letzte Fehler im Index | S7 |
| 38 | POST | `/api/v1/system/reindex?space=` | Systemadmin | 202, baut Index und Suche neu (ein Space oder alle) | S6 |

## Plattform-Verbindung (M9)

| # | Methode | Pfad | Rolle | Anfrage → Antwort | Schritt |
|---|---|---|---|---|---|
| 39 | GET | `/api/v1/spaces/{id}/platform` | Verwalten | `{ kind, baseUrl, projectId, tokenSet: true }`, nie das Token | S11 |
| 40 | PUT | `/api/v1/spaces/{id}/platform` | Verwalten | `{ kind, baseUrl, projectId, token }`, Server testet die Verbindung vor dem Speichern | S11 |
| 41 | DELETE | `/api/v1/spaces/{id}/platform` | Verwalten | – | S11 |

## Audit

Protokolliert wird jede Änderung an **Rechten, Spaces, Tokens, Gruppen, Lizenz und Plattform-Verbindungen**. Inhaltsänderungen stehen in Git, nicht im Audit.

| Aktion | Beispiel `before` → `after` |
|---|---|
| `space.created`, `space.updated`, `space.moved`, `space.archived`, `space.deleted` | `{ parent: "retoure" }` → `{ parent: "retoure-service" }` |
| `role.assigned`, `role.removed`, `role.repoProposalApplied` | `{ role: "Read" }` → `{ role: "Edit" }` |
| `token.created`, `token.revoked` | ohne Token-Wert |
| `group.created`, `group.memberAdded`, `group.memberRemoved` (Quelle API und SCIM) | |
| `user.adminGranted`, `user.deactivated` | |
| `license.installed`, `platform.connected` | |

Aufbewahrung: 2 Jahre, danach löscht ein täglicher Job (`Audit:RetentionDays`).

## SCIM 2.0

Für Identity-Provider (Entra ID, Okta, Keycloak mit Erweiterung). Nur mit SCIM-Token (`sds_`) und Lizenzfunktion `scim`.

| # | Methode | Pfad | Wirkung |
|---|---|---|---|
| 1 | GET | `/scim/v2/Users?filter=userName eq "…"` | Person suchen (Filter: `userName eq`, `externalId eq`) |
| 2 | POST | `/scim/v2/Users` | Person anlegen. Sie kann sich danach anmelden, Zuordnung über `externalId` oder E-Mail beim ersten Login |
| 3 | GET | `/scim/v2/Users/{id}` | Person lesen |
| 4 | PUT | `/scim/v2/Users/{id}` | ersetzen |
| 5 | PATCH | `/scim/v2/Users/{id}` | v. a. `active: false` → **Offboarding**: Sitzungen und API-Tokens wirkungslos |
| 6 | DELETE | `/scim/v2/Users/{id}` | deaktivieren (nicht löschen, Versionen behalten den Autor) |
| 7 | GET | `/scim/v2/Groups?filter=displayName eq "…"` | Gruppe suchen |
| 8 | POST | `/scim/v2/Groups` | Gruppe anlegen, Quelle `Scim` |
| 9 | GET | `/scim/v2/Groups/{id}` | Gruppe lesen |
| 10 | PATCH | `/scim/v2/Groups/{id}` | Mitglieder hinzufügen/entfernen, umbenennen |
| 11 | DELETE | `/scim/v2/Groups/{id}` | Gruppe löschen, Zuweisungen mit |
| 12 | GET | `/scim/v2/ServiceProviderConfig` | was der Server kann (PATCH ja, Bulk nein, Filter ja) |

`/Schemas` und `/ResourceTypes` liefern feste JSON-Dateien und zählen nicht als eigene Logik. Antworten im SCIM-Format (`application/scim+json`), Fehler als SCIM-Error, nicht als ProblemDetails.
