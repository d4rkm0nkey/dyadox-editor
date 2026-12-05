# MR aus dem Browser (M9)

Eine Person ohne Git-Wissen ändert eine Seite aus einem Repo im Browser. Daraus entsteht ein MR. Der Server **klont nichts**. Er nutzt die Commit-API der Plattform, die mehrere Dateiänderungen in einem Aufruf annimmt.

![Ablauf](MR-Bearbeitung/ablauf.viz)

## Adapter

| | GitLab | GitHub |
|---|---|---|
| Commit mit mehreren Dateien | `POST /projects/:id/repository/commits` mit `branch`, `start_sha`, `actions[]` (create, update, delete, move) | Git Data API: Blobs → Tree (`base_tree`) → Commit → `POST /git/refs` |
| MR/PR anlegen | `POST /projects/:id/merge_requests` | `POST /repos/:o/:r/pulls` |
| Status | `GET /projects/:id/merge_requests/:iid` | `GET /repos/:o/:r/pulls/:n` |
| Token | Projekt-Access-Token mit `api`, Rolle Developer | Fine-grained PAT oder GitHub App mit Contents + Pull requests |
| Autor | Commit-Autor = Person (Name, E-Mail), Committer = Token | ebenso |

`IGitPlatform` hat je Anbieter eine Klasse. Der Kern kennt nur die Schnittstelle:

```csharp
public sealed record SubmitRequest(
    string BaseCommit,                 // Drafts.BaseCommit = Quell-Commit der Veröffentlichung
    string BranchName,                 // "superdoc/k3x9-architektur"
    string Title, string Description,
    Author Author,
    IReadOnlyList<FileChange> Changes);

public sealed record FileChange(string RepoPath, FileChangeKind Kind, string? Content, string? PreviousPath);
```

## Konflikte

Offene Frage aus dem Konzept: Was, wenn das Repo sich ändert, während jemand im Browser bearbeitet?

**Vorschlag:** Der Branch startet immer auf dem Commit, auf dem der Entwurf beruht (`start_sha`). Hat sich `main` inzwischen geändert, zeigt die Plattform den Konflikt im MR, wie bei jedem anderen MR. Der Server löst keine Konflikte. Er zeigt im Entwurf nur einen Hinweis „Das Repo hat sich seit Beginn geändert“, sobald eine neue Veröffentlichung auf `main` eintrifft.

## Grenzen

- Nur Dateien im Doku-Ordner (`docsPath`). Pfade außerhalb lehnt der Server ab.
- Ein Entwurf gehört einer Person. Gemeinsames Bearbeiten eines Entwurfs ist nicht vorgesehen.
- Ohne Plattform-Verbindung am Space bleibt nur „Im Repo bearbeiten“.
