---
title: Add a diagram type
covers:
  - app/src/plugins/graph/spec.ts
  - app/scripts/catalog.ts
---
# Add a diagram type

A diagram type with boxes and arrows is one YAML file. First you write it for your own docs, where you see every change at once. If everybody should have it, you then add it to the types that come with Dyadox. How such a file becomes a type is explained in [How a YAML file becomes a diagram type](../How-it-works/Diagram-types.md). If the file is not enough, there are two other guides: [Add a shape for a box](New-shape.md) and [Add a diagram type with its own drawing](New-behavior.md).

## First for your own docs

1. Create `components/own/service-map.plugin.yaml` in a docs folder. The folder below `components/` is only a category. The `name` is the tag in the page. What the field `tags` lists is something else: the kinds of boxes, here `store` and `entry`.

   ```yaml
   name: service-map
   title: Service map
   icon: messaging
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

2. Use it in a page: write `<service-map>` and `</service-map>` with the two lines of the `template` in between. The open editor draws it without a restart.
3. Run `dyadox check`. A mistake in the YAML is reported with its line. Be careful with the names of fields: an unknown field such as `layot:` is accepted and does nothing.
4. Run `dyadox docs`. Then `AGENTS.md` describes the new type, and AI agents can use it.

The diagram editor, completion, the legend and the help for the syntax come from the same file. All fields are in `GraphSpec` in [spec.ts](../../app/src/plugins/graph/spec.ts). The best start is often a type that is already there.

## Then for everybody

1. Put the file into `app/src/plugins/examples/<category>/`, with English and German texts: `title:`, and below it a line `en: …` and a line `de: …`. In the short form `{ en: …, de: … }`, the i18n test takes umlauts and words such as *auf* for German in the code.
2. Put the same file with only German texts into `app/fixtures/handbuch/components/<category>/`. The categories have German names there, such as `architektur`. The arrows are the same. The kinds may be German too, for example `frage` instead of `decision`. Then the English file must name them as `aliases: { de: frage }`, so that both are understood.
3. Choose an `icon`. A shipped type can use the names in [diagramIcons.ts](../../app/src/core/diagramIcons.ts) and `chart`, `workflow`, `columns` and `panel-top`. The test refuses other icons of the app. You can add a new one to `diagramIcons.ts`.
4. Copy the English file to `app/fixtures/handbook-en/components/<category>/` as well. Then show the type in both handbooks in `app/fixtures/`, with an example that people know from their work.

`npm run catalog` comes last, after the checks below. It gives the type a version and keeps this version forever, so that copies in the docs of other people can be updated later.

## Check

Run everything in `app/`. First the tests that do not need the catalog, and a look at a page that uses the type, also with `--theme dark`:

```bash
npm test -- spec format i18n
npm run build
node dist-cli/dyadox.mjs render <page>
```

If you like what you see, give the type its version. The catalog is part of the command line, so build once more, and then add the type to a docs folder that does not have it yet:

```bash
npm run catalog
npm test -- catalog
npm run build
node dist-cli/dyadox.mjs types add service-map --dir /tmp/my-docs
```

## Common mistakes

| What you see | What happened |
|---|---|
| `icon "undefined" is no app icon` | `icon:` is missing. In your own docs it is optional, for shipped types it is not. |
| `catalog is stale, run npm run catalog` | You changed a shipped type. This also happens if you change only a comment, because every version is kept. |
| Your type is at version 3 before anybody has seen it | You ran `npm run catalog` after every attempt. Restore `app/src/plugins/catalog/` from Git, delete the new files of your type in `history/`, and run it once at the end. |
| `npm run catalog` says `removed` or `moved` for a type you did not touch | A file is missing. Bring it back and restore `app/src/plugins/catalog/` from Git before you go on, otherwise the gap becomes a version. |
| New German docs do not have your type | The file in `fixtures/handbuch/components/` is missing. No test reports it. |
| A changed type draws old docs differently | The format is frozen. New tags and arrows are allowed, a new meaning for old ones is not. See [decision 5](../Decisions/0005-format-1-is-frozen-and-guarded-by-a-test.md). |

<!-- verify: ignore components/own/service-map.plugin.yaml -->
