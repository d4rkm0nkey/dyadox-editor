---
description: Write or extend architecture and operations docs with diagrams from the code of this repo
argument-hint: "[area or question, e.g. “returns service”]"
allowed-tools: Bash(dyadox:*), Bash(git log:*), Bash(git ls-files:*), Read, Write, Edit, Glob, Grep
---

Write or extend the Dyadox docs of this repo from the code. Focus: $ARGUMENTS

**Principle: facts from the code, not from imagination.** Every statement about systems, interfaces, tables and processes must be backed by the code, the configuration or the schema. Write down what you cannot back up as an open question, not as a fact.

This is the quick way to a few first pages. If the user wants complete docs that explain how the software works inside, with deep dives and decisions, use the skill `technical-docs` instead.

1. **Get an overview:** find the docs folder (usually `docs/` with an `AGENTS.md`). If there is none, suggest `/dyadox:init` and stop. Read `AGENTS.md`. Look at the existing pages: extend them instead of writing things twice, and keep their language.
2. **Read the code:** entry points, configuration (ports, queues, databases, external URLs), interfaces (controllers, OpenAPI, messages), data model (migrations, entities), deployment (Dockerfile, Compose, Helm, CI).
3. **Plan the pages** (show the plan to the user before you write a lot). In English docs for example:
   - `Architecture.md`: system context (`c4-context`), building blocks (`c4-container`), important decisions.
   - `Architecture/data-model.viz`: `erd` from migrations or entities.
   - `Processes.md`: two to four core processes as `sequence` or `flow`.
   - `Operations.md`: deployment (`deployment`), configuration as a table, monitoring, typical incidents.
4. **Write:** short paragraphs, one paragraph per line, small diagrams (about 12 elements at most, otherwise split them). Include code with `<code-file src lines>` instead of copying it.
5. **Check:** the hook checks every file. At the end, `dyadox check <docs-folder>` without errors.
6. **Report:** which pages are new or changed and which questions remain open. Suggest that the user looks at the diagrams in the app (`dyadox`) and arranges positions by dragging where needed.
