---
description: Set up Dyadox in this repo (docs folder, diagram types, theme, AGENTS.md)
argument-hint: "[folder, default: docs/]"
allowed-tools: Bash(dyadox:*), Bash(git status:*), Read
---

Set up Dyadox in this repo.

1. Check with `dyadox --version` whether the command is installed. If not, tell the user to install it with `npm install -g dyadox` (or from the package `dyadox-x.y.z.tgz`) and stop here.
2. Run `dyadox init $ARGUMENTS`. The command only creates what is missing and overwrites nothing. The start page, templates and `AGENTS.md` are in English; if the docs of this repo are in German, add `--lang de`.
3. Skim the generated `AGENTS.md`, so that you know the available components.
4. If there already is a `CLAUDE.md` or `AGENTS.md` in the root of the repo, suggest adding a sentence there that the docs are in `<folder>/` and have instructions of their own. Change the file only if the user agrees.
5. Report in two or three sentences what was created, and name the next steps: `dyadox` opens the docs in a window, `/dyadox:docs-from-code` writes the first pages from the code, and `dyadox check --format gitlab` (or `sarif`, `junit`) is there for the pipeline.
