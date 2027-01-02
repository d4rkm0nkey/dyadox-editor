---
title: Add a diagram type with its own drawing
covers:
  - app/src/plugins/behaviors.ts
  - app/src/core/registry.ts
---
# Add a diagram type with its own drawing

Most types need no code: [boxes and arrows](New-diagram-type.md) are a YAML file, a piece of HTML with placeholders is one too (`kind: block`, for example the card), and so is a sequence or a board with other names and colors (`extends: sequence`). If your diagram is none of these, you write how it is drawn. This code belongs to Dyadox and not to the docs, so it reaches people with the next version.

This guide adds `<stars>`, which shows ratings:

![Three ratings as stars, drawn by the code below](New-behavior/stars.png)

## Steps

1. Create `app/src/plugins/stars.ts`. This is the complete type:

   ```ts
   // Ratings as stars, one per line: "Search: 4"
   import { registerPlugin } from '../core/registry';
   import { t } from '../core/i18n';

   const ROW = /^\s*(.+?)\s*:\s*([0-5])\s*$/;

   registerPlugin({
     name: 'sd-stars', alias: 'stars', icon: 'chart',
     get title() { return t('views.starsTitle'); },
     get description() { return t('views.starsHint'); },
     editor: 'properties', textContent: true,
     template: '<stars>\n  Search: 4\n  Editor: 5\n</stars>',
     css: 'td { padding: 2px 16px 2px 0; } td + td { color: var(--doc-primary); }',
     render({ raw, root }) {
       const table = document.createElement('table');
       for (const line of raw.split('\n')) {
         const m = ROW.exec(line);
         if (!m) continue;
         const row = table.insertRow();
         row.insertCell().textContent = m[1];
         row.insertCell().textContent = '★'.repeat(Number(m[2]));
       }
       root.replaceChildren(table);
     },
     validate: (raw) => raw.split('\n').flatMap((text, line) =>
       !text.trim() || ROW.test(text) ? [] : [{ line, message: t('views.starsWrong') }]),
   });
   ```

   `render` draws. `validate` finds mistakes, for `dyadox check` and for the marks in the editor. It also runs on the command line, so it must not touch the page. If you know which characters are wrong, add them as `span`, and the editor marks only those instead of the whole line. `editor: 'properties'` gives you an editor with a field for each attribute, and `textContent` adds the text to it.
2. Write the three texts in [messages/views.ts](../../app/src/core/i18n/messages/views.ts), in English and German. They are read with a getter, because the language can change. No test reports an English text that is fixed in the code.
3. Import the file in [behaviors.ts](../../app/src/plugins/behaviors.ts). The app and `dyadox check` both load it, so both know the type.
4. Describe it in `app/src/plugins/examples/numbers/stars.plugin.yaml`. Without such a file no docs can use the type, because types come from `components/`:

   ```yaml
   extends: stars
   title:
     en: Stars
     de: Sterne
   icon: chart
   description:
     en: Ratings as stars
     de: Bewertungen als Sterne
   ```

5. Add the name to the lists of built-in behaviors: two in [spec.test.ts](../../app/tests/spec.test.ts) (otherwise the test rejects your YAML file), `extendMissing` and `extendUnknown` in [messages/graph.ts](../../app/src/core/i18n/messages/graph.ts), `wsExtendExtends` in [messages/diagramEditor.ts](../../app/src/core/i18n/messages/diagramEditor.ts), and the list in `app/FORMAT.md` and `app/FORMAT.de.md`.
6. Go on with the copies for the handbooks, the checks and the catalog in [Then for everybody](New-diagram-type.md#then-for-everybody).

## Check

Copy the YAML file into `components/own/` of a docs folder, and write a page with a good block and one with `Editor: many`. Then, in `app/`:

```bash
npm run build
node dist-cli/dyadox.mjs check <docs>
node dist-cli/dyadox.mjs render <docs>/Good.md
```

`check` has to find the mistake with its line:

```text
Bad.md:5:3  Error  <stars>: Expected "Name: 0 to 5"
```

## Three rules from other pages

- Text from the docs goes into the page as text (`textContent`, as above) or through `setHtml`, never through `innerHTML`. [Why a server on your own computer asks who you are](../How-it-works/Login.md)
- If you draw later, for example after loading something, return a promise. Otherwise `render` takes the picture too early. [How a pipeline finds a broken diagram](../How-it-works/Checking.md)
- If your type gets an editor of its own, let every edit be a function from text to text. It also needs a new value in `EditorKind` and a line in [App.vue](../../app/src/ui/App.vue). [How a click becomes one changed line](../How-it-works/Editing-diagrams.md)

## Common mistakes

| What you see | What happened |
|---|---|
| `Unknown type` in the picture, but `check` finds nothing | `render` uses the built app. Run `npm run build`, not only `build:cli`. |
| The mistake in the block is not reported | `validate` is missing, or it returns nothing for a line it does not understand. |

<!-- verify: ignore app/src/plugins/stars.ts, app/src/plugins/examples/numbers/stars.plugin.yaml, sd-stars, views.starsTitle, views.starsHint, views.starsWrong, Bad.md -->
