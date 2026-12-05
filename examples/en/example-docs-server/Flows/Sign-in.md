# Sign-in

Sign-in via the company login using the **OIDC authorization code flow with PKCE**. The server is the OIDC client (BFF). The browser only gets a cookie, never a token.

![Sign-in](Sign-in/flow.viz)

## Middleware settings

| Setting | Value | Why |
|---|---|---|
| Cookie name | `__Host-superdoc` | `__Host-` enforces `Secure`, `Path=/`, no domain |
| `SameSite` | `Lax` | links from Slack/mail work, write requests from other sites don't |
| Lifetime | 8 h sliding, at most 7 days | a working day without signing in again |
| `SaveTokens` | `false` (M7), `true` only once tokens are needed | as few secrets in the cookie as possible |
| `GetClaimsFromUserInfoEndpoint` | `true` | with some IdPs the groups are only there |
| `MapInboundClaims` | `false` | claim names as in the token (`sub`, `groups`) |
| Cookie content | only `sub`, `uid` (internal id), `adm`, `sid` | groups are loaded from the DB per request (60 s cache), so changes take effect immediately |
| Data Protection | keys in the database (`PersistKeysToDbContext`) | cookies survive restarts and updates, later also across several instances |
| Sign-out | delete the local cookie and call the IdP's `end_session_endpoint` | signing out once is enough |

## Groups from the login

- `Oidc:GroupsClaim` (default `groups`) names the claim. Entra ID delivers IDs instead of names, hence `Oidc:GroupNameMap`, or the recommendation to switch the claim to names in the IdP.
- On every sign-in: groups in the claim that don't exist are created (source `Login`). Memberships with source `Login` that are no longer in the claim are removed.
- This sync does not touch groups from SCIM and the API.
- `Oidc:AdminGroup` (e.g. `superdoc-admins`) sets `IsSystemAdmin` on every sign-in. The **first** system admin comes into being this way or via `SUPERDOC__Bootstrap__AdminEmail`.

## Scripts and automation

| Way | When |
|---|---|
| OIDC access token (client credentials or device flow at the IdP) | the company wants to control everything through the IdP. The server validates the JWT (`JwtBearer`, audience `Oidc:ApiAudience`). A technical client is created as a person with `IsServiceAccount` on its first call. |
| Personal API token `sda_` | easy start, e.g. Terraform provider |

## Without an identity provider

No login without an IdP. For tests and demos there is `Auth:Mode = Development` with a fixed person. This mode only starts if `ASPNETCORE_ENVIRONMENT = Development`, otherwise the server refuses to start.
