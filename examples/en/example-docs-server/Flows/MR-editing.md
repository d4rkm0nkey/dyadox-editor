# MR from the browser (M9)

A person without Git knowledge changes a page from a repo in the browser. This creates an MR. The server **clones nothing**. It uses the platform's commit API, which accepts several file changes in one call.

![Flow](MR-editing/flow.viz)

## Adapters

| | GitLab | GitHub |
|---|---|---|
| Commit with several files | `POST /projects/:id/repository/commits` with `branch`, `start_sha`, `actions[]` (create, update, delete, move) | Git Data API: blobs → tree (`base_tree`) → commit → `POST /git/refs` |
| Create MR/PR | `POST /projects/:id/merge_requests` | `POST /repos/:o/:r/pulls` |
| Status | `GET /projects/:id/merge_requests/:iid` | `GET /repos/:o/:r/pulls/:n` |
| Token | project access token with `api`, role Developer | fine-grained PAT or GitHub App with Contents + Pull requests |
| Author | commit author = person (name, email), committer = token | same |

`IGitPlatform` has one class per provider. The core only knows the interface:

```csharp
public sealed record SubmitRequest(
    string BaseCommit,                 // Drafts.BaseCommit = source commit of the publication
    string BranchName,                 // "superdoc/k3x9-architecture"
    string Title, string Description,
    Author Author,
    IReadOnlyList<FileChange> Changes);

public sealed record FileChange(string RepoPath, FileChangeKind Kind, string? Content, string? PreviousPath);
```

## Conflicts

Open question from the concept: what if the repo changes while someone is editing in the browser?

**Proposal:** The branch always starts on the commit the draft is based on (`start_sha`). If `main` has changed in the meantime, the platform shows the conflict in the MR, as with any other MR. The server resolves no conflicts. It only shows a notice "The repo has changed since you started" in the draft as soon as a new publication arrives on `main`.

## Limits

- Only files in the docs folder (`docsPath`). The server rejects paths outside it.
- A draft belongs to one person. Editing a draft together is not planned.
- Without a platform connection on the space, only "Edit in repo" remains.
