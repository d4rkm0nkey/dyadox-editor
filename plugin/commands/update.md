---
description: Bring the docs in line with code changes (since the target branch or a given ref)
argument-hint: "[git ref or --all, default: origin/main]"
allowed-tools: Bash(dyadox:*), Bash(git diff:*), Bash(git log:*), Bash(git merge-base:*), Read, Write, Edit, Glob, Grep
---

Bring the Dyadox docs up to date with the code. Base for the comparison: $ARGUMENTS (empty = `origin/main`).

This is the core of “the AI maintains the docs in the same merge request as the code”. Write in the language the docs are written in.

**With `--all`** it is about everything that was overlooked so far: `dyadox drift <docs-folder> --all` instead of steps 1 and 2. Each page is listed with the commit of its last change. `git diff <commit> -- <file>` shows what the page does not know yet. Use `--fix` only at the end, because every change to a page counts as a review of it. If a text is still right, only report that. In steps 5 to 7 use `HEAD` as the base.

1. **Collect the changes:** run `git diff --stat $(git merge-base <ref> HEAD)` and read the diff of the relevant files. Ignore pure formatting, tests and dependency updates.
2. **Find the affected pages:**
   - `dyadox drift <docs-folder> --base <ref>` lists pages that cover changed files through `<code-file>`, a link or `covers:` in the front matter and have not been adjusted in this merge request. `--fix` corrects line ranges that have moved (`lines="…"`) by itself; where the code inside the range has changed, check the text.
   - Also search for the file names: not every page refers to its code explicitly.
   - Pages on the topics concerned: new or changed endpoints, messages, tables, configuration, external systems, deployment.
   - `dyadox check <docs-folder> --changed --base <ref>` shows references that broke through renaming or deleting.
3. **Change** only what the code has really changed. Adjust diagrams minimally (add an element, move an arrow) instead of rewriting them, so that the positions in `layout.json` are kept. One paragraph per line.
4. **Invent nothing:** if it is unclear whether a change is intended, note it as a question to the user instead of writing it into the docs.
5. **Check:** `dyadox check <docs-folder>` without errors.
6. **Cross-check the diagram changes:** `dyadox diff <docs-folder> --base <ref>`. Every change it reports must match a change in the code. Correct anything you did not intend.
7. **Report:** run `dyadox drift` once more: adjusted pages disappear from the list, what remains is left open on purpose. Then give the list “code change → adjusted page”, what you deliberately did not adjust (with the reason), and the path to `.dyadox/diff/report.md`.
