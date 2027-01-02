---
status: proposed
date: 2026-12-05
recovered: 2027-01-01
covers:
  - app/src/core/components.ts
  - app/src/core/catalog.ts
---
# 3. Diagram types are files of the docs

## Context and problem

Teams draw different things. One needs a fifth kind of box, another its own colors for its environments. If the types are part of the program, every wish waits for a release, and every release can change how old docs look.

## Options

**Files of the docs.** `dyadox init` copies a description of each type to `components/`. From then on it belongs to the team.

You may also ask about: **built-in types with settings**.

## Decision

Chosen: files of the docs. “There are no hard-wired types: the app only ships examples […] which can be copied into the documentation, changed or deleted” ([components.ts](../../app/src/core/components.ts)). Exceptions are `<code-file>`, `<web-panel>` and the behaviors a type can build on with `extends:`, for example boards and sequences, because they need program code.

A copy has a price: it never gets better by itself. One day later commit `70ad395` added the catalog. It knows every version that was ever shipped, so a team can bring an improvement into its changed copy with a three-way merge. It still holds that the app never writes into the docs by itself.

## Consequences

- Good, because a team changes a type today, and an agent can do it too. It is a text file.
- Good, because an update of Dyadox does not change the types of your docs: kinds, colors and arrows stay as your team has them. The code that draws them and the default theme do change with an update.
- Bad, because every field of the description is part of the [frozen format](0005-format-1-is-frozen-and-guarded-by-a-test.md).
- Bad, because every shipped version of a type stays in the repo forever, in `app/src/plugins/catalog/history/`. Without the old text there is no three-way merge.
- Bad, because an improvement in a type does not reach existing docs. A fix that everybody needs must be in the code, as in commit `617a7ed`.

## More information

How it works: [How a YAML file becomes a diagram type](../How-it-works/Diagram-types.md). In effect since the first commit (`1f1b80d`, 2026-12-05).
