---
title: How a YAML file becomes a diagram type
covers:
  - app/src/core/components.ts
  - app/src/core/catalog.ts
  - app/src/core/merge.ts
  - app/src/plugins/graph/spec.ts
---
# How a YAML file becomes a diagram type

A diagram type such as `<flow>` or `<c4-context>` is not part of the program. It is a YAML file in the docs, and Dyadox builds everything from it: the tag, the colors, the editor, the completion and the error messages. When a new version of Dyadox brings a better file, you can merge it into yours, even if you changed it.

## Every team draws something different

One team needs a box for a data pipeline, another wants its environments in three colors. If the types were part of the program, each wish would be a new option, and each release could change how existing docs look.

The opposite, a folder of small programs as plugins, would solve that and bring a new problem: opening docs would mean running their code. And an AI agent that needs a new type would have to write a program.

## A description is enough for most types

Most diagrams are the same thing in different clothes: boxes, lines and groups. Their parser, layout and editor are always the same. Only the words and the looks differ, and those fit into a description. This is a complete type:

```yaml
name: service-map
title: Service map
direction: lr
tags:
  store: { label: Store, color: success, shape: cylinder }
  entry: { label: Entry point, color: primary, rank: first }
arrows:
  "->": { label: calls }
  "..>": { label: eventually, dashed: true, end: triangle-open }
template: |
  Gateway [entry] -> Orders
  Orders ..> Stock [store]: reserve
```

Saved as `components/own/service-map.plugin.yaml` in the docs, it works at once, also in an open editor. These docs contain exactly this file, so you can see here what it draws:

<service-map>
  Gateway [entry] -> Orders
  Orders ..> Stock [store]: reserve
  Gateway -> Customers
</service-map>

From these twelve lines `buildGraphPlugin` in [plugins.ts](../../app/src/plugins/graph/plugins.ts) makes all of this:

| Part | Result for this file |
|---|---|
| Tag | `<service-map>`, in the page a custom element `<sd-service-map>` |
| Attributes | `direction`, `layout`, `look`, `legend` |
| Parser | knows the arrows `->` and `..>` and, from `tags:`, the kinds of boxes `store` and `entry` |
| Styles | one CSS class per kind, colors from the theme |
| Editor and completion | both kinds and both arrows are offered |
| Check | `A => B` gives “Unknown arrow => – did you mean ->? Allowed are: ->, ..>” |

## Three kinds of description

- **A graph**, as above. It needs no code at all.
- **A block** (`kind: block`): attributes and a piece of HTML with placeholders, for example the card and the KPI.
- **An extension** (`extends: sequence`): some diagrams are no graphs. A sequence, a timeline or a board has its own parser and drawing code in the program, and some have their own editor. The file gives it a name, texts and colors.

The third kind shows where the idea ends: a type that works differently from everything that exists needs code.

## Your copy can still be updated

`dyadox init` copies the types into your docs, and from then on they are yours. But then you would never get an improvement. So each copy remembers where it comes from, in a line at the top:

```yaml
origin: flow@1
```

Dyadox keeps every version it ever shipped, in `app/src/plugins/catalog/history/`. So it can ask two questions: did you change your copy since version 1, and did Dyadox change it? Suppose your copy comes from version 1 and Dyadox is at version 5. Look at the last row, it is the reason for the history:

| Your copy | Dyadox | What an update does |
|---|---|---|
| unchanged | unchanged | nothing |
| unchanged | newer version | takes the new file |
| changed | unchanged | nothing |
| changed | newer version | merges: what changed between 1 and 5 goes into your file (on the command line with `--merge`) |

The merge compares lines, not YAML values, so that your comments and your order stay. Here is a real one. Somebody set `icon: star` and `direction: tb` in a copy of `flow@1`, and version 5 had changed a few lines elsewhere. Both are in the result, without a question. But if you changed the label of `start` and version 5 changed the same line, you have to decide (shortened, the real mark includes two lines next to it that version 5 changed as well):

```text
<<<<<<< docs
  start: { label: Begin, color: success, shape: pill }
=======
  start: { label: Start, color: success, shape: pill, rank: first }
>>>>>>> flow@5
```

As long as such a mark is in the file, `origin:` stays at the old version. So the update counts as open until you have decided. Then `dyadox types keep flow` says that you are done.

## Broken files, deleted types and old copies

**An update can break pages.** A new version could drop an arrow that your pages use. So before `dyadox types update` writes a new version, it reads every use of the type in your docs with it. If one that was fine would get an error, the type stays as it is. A dropped kind is not noticed, because an unknown word in `[ ]` is no error, only a label without a meaning. A merge with conflicts is written without this check.

**A broken file must not take the diagrams away.** You are editing a type, and for a moment the YAML is wrong. In the open window the last version that worked stays active, and the error is shown with its line. If you load the page again before you have repaired it, each diagram of this type shows a message in its place. The same happens if the file is deleted, and for a shipped type the message has a button that restores it.

**Two files that define the same type.** The folders below `components/` are only for order, the `name:` in the file is global. The second file gets an error, the first stays.

**Was it deleted or is it new?** If a type is missing in your docs, either Dyadox has added it since or your team deleted it on purpose. The file cannot tell. So Dyadox remembers per person which state of the catalog they have seen, and marks only newer types as new. You can still add the others.

**The program must understand old copies.** Somewhere there is a team with `flow@1` and the newest Dyadox. The program must never expect a field that an old file does not have.

## Limits

- Unknown fields are ignored without a message: `layot: tree` is valid and does nothing. They are an error only with `extends:`.
- An improvement reaches nobody by itself. If a mistake must be fixed for everybody, it has to be fixed in the code.
- Docs without type files in `components/` have no diagram types. Only a single file opened without its folder, pages that embed the editor and ask for it, and the tag `<dyadox-diagram>` get the shipped ones.

## In the code

| What | Where |
|---|---|
| Loading, watching, errors per file | [components.ts](../../app/src/core/components.ts) |
| Reading and checking a description | `parseSpec` in [spec.ts](../../app/src/plugins/graph/spec.ts) |
| Building the type | `buildGraphPlugin` in [plugins.ts](../../app/src/plugins/graph/plugins.ts) |
| State of a copy, update | `classify` in [catalog.ts](../../app/src/core/catalog.ts) |
| Three-way merge | `merge3` in [merge.ts](../../app/src/core/merge.ts) |
| The shipped types | `app/src/plugins/examples/` (English), `app/fixtures/handbuch/components/` (German) |

What must always hold when you change this code:

- Texts in `history/` never change. Their hash is in the catalog, and [catalog.test.ts](../../app/tests/catalog.test.ts) notices a difference.
- Every field that a description can have is part of the [frozen format](../Decisions/0005-format-1-is-frozen-and-guarded-by-a-test.md): add, never rename.
- The app never writes into `components/` without being asked.

How to add a type: [Add a diagram type](../Guides/New-diagram-type.md). Why types are files: [decision 3](../Decisions/0003-diagram-types-are-files-of-the-docs.md).
