---
title: Add a command with a key
covers:
  - app/src/core/commandDefs.ts
  - app/src/core/lock.ts
  - app/src/core/single.ts
---
# Add a command with a key

Almost everything that Dyadox can do by keyboard is a command. You describe it once, and it appears in the palette and in the list of keys, where people can change its key. This guide adds “Copy path of this page” with Ctrl+Alt+Y.

A good example in the repo is the commit that made the page tree hideable, `e4037ed`.

## Steps

1. **Describe it** in `SPECS` in [commandDefs.ts](../../app/src/core/commandDefs.ts). `Mod` is Ctrl, and ⌘ on a Mac.

   ```ts
   { id: 'app.copyPath', category: 'file', keys: ['Mod+Alt+Y'] },
   ```

   This key works in the whole app, except while a dialog is open. If it should work only in one editor, add a `scope`: `'editor.graph'` for the diagram editor, `'editor.md'` for the page, `'tree'` for the page tree. There it wins over a key of the whole app. Search the list for the key first: Ctrl+D in the diagram editor, for example, already duplicates a box.

2. **Name it** in [messages/core.ts](../../app/src/core/i18n/messages/core.ts), in English and in German. The key of the text follows from the id: `app.copyPath` becomes `cmdAppCopyPath`. With `cmdAppCopyPathHint` you can add a sentence for the palette.

   ```ts
   cmdAppCopyPath: 'Copy path of this page',
   cmdAppCopyPath: 'Pfad dieser Seite kopieren',   // in the German part
   ```

3. **Do it**, in the component that knows what is needed. A command of the whole app belongs in `useCommands({ … })` in [App.vue](../../app/src/ui/App.vue). With `enabled` it disappears from the palette when it cannot run.

   ```ts
   'app.copyPath': {
     run: () => { void navigator.clipboard.writeText(entryFile(top()!)); },
     enabled: () => !!top(),
   },
   ```

4. **Think of the two lists.** Does the command change files? Then add its id to `WRITING` in [lock.ts](../../app/src/core/lock.ts). Does it need the whole folder? Then add it to `NEEDS_FOLDER` in [single.ts](../../app/src/core/single.ts). Our command does neither.
5. **Describe the key in the handbook**: `app/fixtures/handbook-en/Keyboard.md` and `app/fixtures/handbuch/Tastatur.md`.

## Check

```bash
npm run typecheck
npm test -- keys i18n lint
```

Then start the editor, press Ctrl+Shift+P and type “copy path”. The command is in the list with its key. Press the key while the cursor is in a page, too, because CodeMirror and Vim have keys of their own.

## Common mistakes

| What you see | What happened |
|---|---|
| `„Mod+Shift+F“ doppelt in global: app.copyPath und app.searchReplace` | “Used twice in global”: the key is taken. The tests speak German. This one compares the keys within one scope, for German and US keyboards. It does not notice if a global key is also used in the page editor. |
| `Property 'cmdAppCopyPath' is missing in type …` | The German text is missing. The type of the German part comes from the English one. |
| The command is in the palette although the page is locked | It is missing in `WRITING`. No test finds this. The store still refuses the change. |
| The command is not in the palette | No component that is open at the moment has registered it with `useCommands`, or `enabled` says no. |
| Nothing happens in the editor, but it works in the tree | Look at `forms` and `code` in the description. They say whether the key also works while you write. |

<!-- verify: ignore e4037ed, app.copyPath, cmdAppCopyPath, cmdAppCopyPathHint -->
