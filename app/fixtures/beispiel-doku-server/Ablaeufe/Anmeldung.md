# Anmeldung

Anmeldung über den Firmen-Login per **OIDC Authorization Code Flow mit PKCE**. Der Server ist der OIDC-Client (BFF). Der Browser bekommt nur ein Cookie, nie ein Token.

![Anmeldung](Anmeldung/ablauf.viz)

## Einstellungen der Middleware

| Einstellung | Wert | Warum |
|---|---|---|
| Cookie-Name | `__Host-superdoc` | `__Host-` erzwingt `Secure`, `Path=/`, keine Domain |
| `SameSite` | `Lax` | Links aus Slack/Mail funktionieren, Schreib-Anfragen von fremden Seiten nicht |
| Laufzeit | 8 h gleitend, höchstens 7 Tage | Arbeitstag ohne neue Anmeldung |
| `SaveTokens` | `false` (M7), `true` erst wenn Tokens gebraucht werden | so wenig Geheimnisse im Cookie wie möglich |
| `GetClaimsFromUserInfoEndpoint` | `true` | Gruppen stehen bei manchen IdPs nur dort |
| `MapInboundClaims` | `false` | Claim-Namen wie im Token (`sub`, `groups`) |
| Cookie-Inhalt | nur `sub`, `uid` (interne Id), `adm`, `sid` | Gruppen werden je Anfrage aus der DB geladen (60 s Cache), so wirken Änderungen sofort |
| Data Protection | Schlüssel in der Datenbank (`PersistKeysToDbContext`) | Cookies überleben Neustart und Update, später auch über mehrere Instanzen |
| Abmelden | lokales Cookie löschen und `end_session_endpoint` des IdP | einmal abmelden reicht |

## Gruppen aus dem Login

- `Oidc:GroupsClaim` (Voreinstellung `groups`) nennt den Claim. Entra ID liefert IDs statt Namen, daher gibt es `Oidc:GroupNameMap` oder die Empfehlung, den Claim im IdP auf Namen umzustellen.
- Bei jeder Anmeldung: Gruppen im Claim, die es nicht gibt, werden angelegt (Quelle `Login`). Mitgliedschaften mit Quelle `Login`, die nicht mehr im Claim stehen, werden entfernt.
- Gruppen aus SCIM und API fasst dieser Abgleich nicht an.
- `Oidc:AdminGroup` (z. B. `superdoc-admins`) setzt `IsSystemAdmin` bei jeder Anmeldung. Der **erste** Systemadmin entsteht so oder über `SUPERDOC__Bootstrap__AdminEmail`.

## Skripte und Automatisierung

| Weg | Wann |
|---|---|
| OIDC-Access-Token (Client Credentials oder Device Flow beim IdP) | Firma will alles über den IdP steuern. Der Server prüft das JWT (`JwtBearer`, Audience `Oidc:ApiAudience`). Ein technischer Client wird beim ersten Aufruf als Person mit `IsServiceAccount` angelegt. |
| Persönliches API-Token `sda_` | einfacher Einstieg, z. B. Terraform-Provider |

## Ohne Identity-Provider

Kein Login ohne IdP. Für Tests und Vorführungen gibt es `Auth:Mode = Development` mit einer festen Person. Dieser Modus startet nur, wenn `ASPNETCORE_ENVIRONMENT = Development` ist, sonst verweigert der Server den Start.
