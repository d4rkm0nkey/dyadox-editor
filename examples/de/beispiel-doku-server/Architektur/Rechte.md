# Rechte

Umsetzung der Regeln aus dem Konzept: **Rechte hängen an Spaces**, Spaces sind verschachtelt, neue Spaces sind „intern“. Alles läuft durch **eine** Klasse: `AccessResolver`.

## Rollen

| Rolle | Code | Darf | Gilt in |
|---|---|---|---|
| Lesen | `Role.Read` | Seiten sehen, suchen, Backlinks, Versionen | allen Spaces |
| Kommentieren | `Role.Comment` | wie Lesen; Kommentare erst mit SuperDoc Cloud | (vorbereitet) |
| Bearbeiten | `Role.Edit` | Dateien in Server-Spaces schreiben, Entwürfe für Repo-Spaces anlegen | Server-, Entwurfs-Spaces |
| Verwalten | `Role.Manage` | Rollen vergeben, Unter-Spaces anlegen, Tokens, umhängen, archivieren | allen Spaces |
| Systemadmin | `Users.IsSystemAdmin` | alles, Lizenz, Audit, globale API-Tokens | Server |

Rollen sind **geordnet** (`Read < Comment < Edit < Manage`). Die effektive Rolle ist das Maximum aller Quellen. Es gibt keine Verbote („deny“). Einschränken geht nur über `InheritRoles = false` oder `Visibility = Restricted` an einem Unter-Space.

## Wie die effektive Rolle entsteht

![Algorithmus](Rechte/algorithmus.viz)

Als Code ist das eine kleine, reine Funktion über einem unveränderlichen Schnappschuss:

```csharp
internal sealed class AccessSnapshot   // einmal geladen, unveränderlich, Version = AccessVersion
{
    public Role RoleOf(User user, SpaceId spaceId)
    {
        if (user.IsSystemAdmin) return Role.Manage;
        var space = Spaces[spaceId];
        if (space.BaseSpaceId is { } baseId) space = Spaces[baseId];       // Vorschau/Entwurf

        var role = Role.None;
        for (var s = space; s is not null; s = s.InheritRoles ? Parent(s) : null)
            role = Max(role, AssignedRole(s.Id, user.Id, user.GroupIds));  // Person, Gruppen, Everyone

        if (EffectiveVisibility(space) == Visibility.Internal) role = Max(role, Role.Read);
        if (space.ArchivedAt is not null && role < Role.Manage) return Role.None;
        return role;
    }
}
```

- **Schnappschuss** = alle Spaces (Id, Parent, Visibility, InheritRoles, Archived) und alle Zuweisungen. Bei 2.000 Spaces und 20.000 Zuweisungen sind das wenige MB.
- Jede Änderung an Spaces, Rollen oder Gruppen erhöht `AccessVersion` in derselben Transaktion. Der Resolver lädt den Schnappschuss neu, wenn die Version sich geändert hat.
- **Gruppen der Person** kommen aus `GroupMembers` und werden je Anfrage einmal geladen (`ICurrentUser.GroupIds`), Cache 60 s.
- `GetVisibleSpacesAsync` rechnet `RoleOf` für alle Spaces und cacht das Ergebnis je `(UserId, AccessVersion)`. Das ist der Filter für Suche, Navigation, SSE und Backlinks.

## Beispiel

Aus dem Konzept: Domäne „Retoure“ mit Bereichen für Service und Technik.

| Space | Art | Visibility | InheritRoles | Zuweisungen |
|---|---|---|---|---|
| `retoure` | Server | Internal | – | `retoure-po`: Verwalten |
| └ `retoure-service` | Server | Inherit | ja | `customer-service`: Bearbeiten |
| └ `retoure-technik` | Server | **Restricted** | ja | `team-loans`: Bearbeiten |
| &nbsp;&nbsp;└ `retoure-api` | Repo | Inherit | ja | aus `superdoc.yml`: `team-loans`: Lesen |
| &nbsp;&nbsp;└ `retourenportal` | Repo | Inherit | ja | – |

Ergebnis:

| Person (Gruppen) | retoure | retoure-service | retoure-technik | retoure-api |
|---|---|---|---|---|
| Ana (`retoure-po`) | Verwalten | Verwalten | Verwalten | Verwalten |
| Ben (`customer-service`) | Lesen | **Bearbeiten** | **unsichtbar (404)** | **unsichtbar (404)** |
| Cem (`team-loans`) | Lesen | Lesen | Bearbeiten | Bearbeiten |
| Dora (keine Gruppe) | Lesen | Lesen | unsichtbar | unsichtbar |

*Cem bekommt in `retoure-api` „Bearbeiten“ vom Eltern-Space geerbt. Im Repo-Space heißt das: Entwürfe mit MR anlegen (M9), nicht direkt schreiben.*

## Durchsetzen an jedem Endpunkt

Jeder Endpunkt mit `{space}` bekommt einen Filter. Er löst den Slug auf, prüft die Rolle und legt den Space in `HttpContext.Items` ab. Fehlt das Leserecht, gibt es **404**, fehlt nur das höhere Recht **403**.

```csharp
var files = app.MapGroup("/api/spaces/{space}").RequireAuthorization();

files.MapGet("/file", ReadFile).RequireSpaceRole(Role.Read);
files.MapPut("/file", WriteFile).RequireSpaceRole(Role.Edit).RequireSpaceKind(SpaceKind.Server, SpaceKind.Draft);
```

Ein **Architekturtest** zählt alle Endpunkte mit `{space}` oder `{id}` und schlägt fehl, wenn einer weder `RequireSpaceRole` noch `RequireSystemAdmin` noch `AllowAnonymous` hat.

## Wer darf was in der API?

| Aktion | nötige Rolle |
|---|---|
| Space lesen, suchen, Backlinks, Versionen | Lesen |
| Datei schreiben, umbenennen, löschen (Server-Space) | Bearbeiten |
| Entwurf für Repo-Space anlegen und als MR einreichen | Bearbeiten |
| Unter-Space anlegen | Verwalten am Eltern-Space |
| Space umhängen | Verwalten am Space **und** am neuen Eltern-Space |
| Rollen vergeben | Verwalten; vergeben werden kann höchstens `Manage` |
| Veröffentlichungs-Token anlegen, widerrufen | Verwalten |
| Space archivieren, wiederherstellen | Verwalten |
| Space endgültig löschen (nur archivierte) | Systemadmin |
| Gruppen anlegen, Mitglieder (Quelle API) | Systemadmin |
| Lizenz, Audit, globale API-Tokens, Reindex | Systemadmin |

## Veröffentlichungs-Token und `superdoc.yml`

- Ein Veröffentlichungs-Token gehört zu **genau einem** Repo-Space und darf nur `POST /api/v1/publish` und `DELETE /api/v1/previews/{ref}` aufrufen. Es ist keine Person und hat keine Rolle.
- `access` in `superdoc.yml` wird zu Zuweisungen mit `Source = Repo`. Jede Veröffentlichung ersetzt alle Repo-Zuweisungen dieses Space. Admin-Zuweisungen bleiben.
- Grenzen aus `SpacePolicies` sind stärker: `NeverInternal` erzwingt `Restricted`, `AllowedParentSlug` lehnt ein anderes `parent` ab, `AcceptRepoProposals = false` ignoriert `access`.
- Ein Vorschlag darf höchstens `Edit` vergeben, nie `Manage`.

## Rechte-Tests (Pflicht vor jedem Release)

| Test | Erwartung |
|---|---|
| Dora ruft `GET /api/spaces/retoure-technik/files` | 404, gleiche Antwort wie bei einem Space, den es nicht gibt |
| Dora sucht ein Wort, das nur in `retoure-api` steht | 0 Treffer |
| Dora öffnet eine Seite in `retoure`, die `retoure-api` einbettet | Seite 200, Einbettung 404 → Platzhalter „kein Zugriff“ |
| Backlinks einer Seite in `retoure`, auf die `retoure-technik` verlinkt | Link aus `retoure-technik` fehlt für Dora |
| SSE: Änderung in `retoure-technik` | kommt bei Cem an, nicht bei Ben |
| Live: Ben öffnet eine Seite in `retoure-technik` | `error` `not-found`, genau wie die 404 bei REST |
| Live: Ben hat eine Seite offen, ihm wird das Leserecht entzogen | `closed` mit `access`, keine weiteren Schritte |
| `/api/resolve?link=space:retoure-api/X.md` für Ben | 404, kein Titel |
| Ben schreibt in `retoure` | 403 (er sieht den Space, darf aber nicht schreiben) |
| Umhängen von `retoure-technik` unter `retoure-service` mit `dryRun` | Liste: wer gewinnt oder verliert welche Rolle |
| Token von `retoure-api` veröffentlicht mit `space: retourenportal` | 403, nichts geschrieben |
| `superdoc.yml` schlägt `access.edit: [alle]` vor, Policy `AcceptRepoProposals = false` | keine Repo-Zuweisungen |
