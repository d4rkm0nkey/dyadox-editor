# Publishing

Repos send their docs via pipeline (**push**). The server needs no access to the Git platform. The flow with all checks is shown in [Flows → Publishing](../Flows/Publishing.md).

## Endpoints

| # | Method | Path | Authentication | Request → response | Step |
|---|---|---|---|---|---|
| 42 | POST | `/api/v1/publish` | publishing token `sdp_` | `multipart/form-data`: `manifest` (JSON) + `package` (`.tar.gz`) → 200 `PublicationDto` | S5 |
| 43 | GET | `/api/v1/publish/{publicationId}` | token of the same space or Read | `PublicationDto` | S5 |
| 44 | DELETE | `/api/v1/previews/{ref}` | token of the base space | delete preview `slug~ref` (MR closed) | S10 |
| 45 | GET | `/ci/gitlab.yml` | none | CI template for GitLab, server URL already filled in | S5 |
| 46 | GET | `/ci/github.yml` | none | workflow step for GitHub Actions | S5 |

*The numbers continue those of the admin API (1–41 there).*

Publishing runs **synchronously**: the pipeline waits until the new version is visible (typically under 2 s). Indexing and search run in the background afterwards. That way the pipeline reports real errors, and no status polling is needed.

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

- `space` must match the token, otherwise **403** and nothing is written.
- `preview: "mr-42"` writes into the preview space `retoure-api~mr-42`. If it doesn't exist, the server creates it.
- `sha256` is the checksum of the package. If it doesn't match, **400**.
- M9 needs `docsPath` and `repoUrl` to build an MR from a draft.

## Package

- `tar.gz` with the source files, paths relative to the docs folder.
- Allowed: regular files with an allowed extension (see [Storage → Limits](../Architecture/Storage.md#sizes-and-limits)).
- **Forbidden** and rejected with 400: symlinks, hard links, devices, absolute paths, `..`, files over the limit, more than 5,000 entries, more than 200 MB unpacked.
- Reading uses `System.Formats.Tar.TarReader` **entry by entry in memory**, every path goes through `SpacePath`, every content gets its SHA-256. Nothing is unpacked to disk. The limit of 200 MB unpacked keeps memory small.

## `superdoc.yml` in the docs folder

```yaml
space: retoure-api            # must match the token
name: Retoure API             # display name (optional)
parent: retoure-technik       # proposal: under which space (optional)
access:                       # proposal: additional roles (optional)
  read: [team-loans]
  edit: [team-loans]           # allowed: read, comment, edit. Never manage.
visibility: restricted        # proposal: internal | restricted (optional)
```

| Field | Effect | Limited by `SpacePolicies` |
|---|---|---|
| `space` | required, must equal the token space | – |
| `name` | sets `Spaces.Name` | – |
| `parent` | moves the space, **only if** the person who created the token has Manage on the target | `AllowedParentSlug` |
| `access` | replaces all assignments with `Source = Repo` | `AcceptRepoProposals` |
| `visibility` | sets `Visibility` | `NeverInternal` enforces `restricted` |

The server does **not** create unknown groups in `access`. It reports them as a warning in the response.

## Response

```json
{
  "id": "0193a2ff-…",
  "space": "retoure-api",
  "status": "Published",
  "changeSet": "0193a301-…",
  "changed": { "added": 2, "changed": 5, "removed": 0 },
  "warnings": ["Group 'team-simz' from superdoc.yml does not exist."],
  "url": "https://superdoc.firma.de/s/retoure-api"
}
```

`status`: `Published`, `Unchanged` (same version), `Rejected` (with `errors[]`, HTTP 400).

## CLI: `superdoc publish`

The CLI belongs to the Node package from phase 1 and is not part of the .NET server. Before uploading, it runs all checks that work without a server, so that errors stop the pipeline:

1. Read and check `superdoc.yml`.
2. Parse all pages with `@superdoc/core`: syntax errors in components, broken links and embeds within the space.
3. Build the package (only allowed extensions, respect `.gitignore`), compute the checksum.
4. Upload, print the response, exit with code 1 on `Rejected`.

```bash
superdoc publish docs/ \
  --server https://superdoc.firma.de \
  --token "$SUPERDOC_TOKEN" \
  [--preview "mr-$CI_MERGE_REQUEST_IID"]
```

## CI templates

```yaml
# GET /ci/gitlab.yml  →  in the project: include: - remote: https://superdoc.firma.de/ci/gitlab.yml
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

For customers **without internet** in CI, the server also ships the CLI itself (`/ci/superdoc-cli.tgz`, a static file, not counted as an endpoint).
