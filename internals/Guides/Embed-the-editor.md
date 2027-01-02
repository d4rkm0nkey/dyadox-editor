---
title: Put the editor into your own web app
covers:
  - app/src/lib.ts
  - app/src/core/backend.ts
---
# Put the editor into your own web app

At the end of this page the whole editor runs in a page of yours, and its files come from your code. You call one function, `mountEditor`, and give it an object with eleven members, the `Backend`. Where the files really are, in a database or in memory, is not visible to the editor. Why it is built like this is in [decision 9](../Decisions/0009-the-editor-is-a-library-behind-a-backend-interface.md).

## The smallest page that works

1. Build the library. The result is the folder `app/dist-lib/`, with fonts and styles.

   ```bash
   cd app
   npm install
   npm run build:lib
   ```

2. Put this next to the folder `dist-lib/` as `try.html`. The “database” is a `Map` with one page in it:

   ```html
   <!doctype html>
   <body style="margin: 0">
   <div id="editor" style="height: 100vh"></div>
   <script type="module">
     import { mountEditor } from './dist-lib/dyadox-editor.js';

     const rows = new Map([['README.md', { text: '# Hello\n\nChange me.\n', version: '1' }]]);
     let n = 1;

     const backend = {
       fileUrl: (path) => '/files/' + path,
       listFiles: async () => ({
         root: 'Example',
         files: [...rows.keys()].map((path) => ({ path, type: 'file' })),
       }),
       readText: async (path) => rows.get(path) ?? null,
       async writeText(path, text, base) {
         const now = rows.get(path)?.version;
         if (now !== base.version) {
           return { ok: false, conflict: true, current: now, message: 'Somebody else saved' };
         }
         const version = String(++n);
         rows.set(path, { text, version });
         return { ok: true, version };
       },
       writeRaw: async () => { throw new Error('No pictures in this example'); },
       remove: async (path) => { rows.delete(path); },
       rename: async (from, to) => { rows.set(to, rows.get(from)); rows.delete(from); },
       mkdir: async () => {},
       subscribe: () => () => {},
       prefs: { load: async () => ({ data: {} }), save: async () => {}, saveOnExit: () => {} },
       keyBindings: { load: async () => ({ list: [] }), save: async () => {} },
     };

     window.rows = rows; // to play with it in the console
     await mountEditor(document.getElementById('editor'), { backend, shippedTypes: true });
   </script>
   ```

3. Serve the folder with any web server, for example `python3 -m http.server 8000 --bind 127.0.0.1`, and open `http://127.0.0.1:8000/try.html`.
4. Type something. Then open the console of the browser and be the other person: `rows.set('README.md', { text: '# Theirs\n', version: '99' })`. Type again.

The save is refused, because your version is no longer the current one, and the editor asks:

![The editor in the page, with the question about the conflict](Embed-the-editor/conflict.png)

## Two rules your server must keep

**`readText` returns `null` only if the file does not exist.** Everything else must throw an error: no permission, no connection, too large. `null` means “empty, you may write here”. If you return it for a lost connection, the person sees an empty page and types into it. The save then ends with “Not saved”, or with a question about a text they have never seen.

**`writeText` compares and writes in one step.** In the example nothing can come between the two lines. In a database this needs a condition, for example `UPDATE … WHERE path = ? AND version = ?`, and a conflict if no row has changed.

## What you can leave out, and what you lose

| Without | What happens |
|---|---|
| `version` | The editor reads each file again before it saves. What is written between this look and the save is lost. |
| `apply` | A rename and the links to it are changed file by file, and can stop halfway. See [You rename a page](../Walkthroughs/Rename.md). |
| `readTexts` | One request for each page at the start, because links and search need all texts. |
| `live` | No live editing. Two people in one page get the question from the picture. The messages to send and receive are `LiveIn` and `LiveOut` in [live.ts](../../app/src/core/live.ts), the idea is in [Live editing](../How-it-works/Live-editing.md). |
| `service` | No author from Git, no embedded code (`<code-file>` shows an error instead, also for files in the docs), and no AI assistant unless you pass your own as `assistant`. |

`subscribe` is required, but it may do nothing, as above. Then the editor learns about changes by others only when it saves. If you want to report changes at once, call `on.file` for each of them; its fields are in `FileEvent` in [backend.ts](../../app/src/core/backend.ts). If your connection was interrupted, call `on.reset`. Otherwise the editor goes on with old texts and does not know it.

## Options to decide on

All options are in `MountOptions` in [lib.ts](../../app/src/lib.ts). The first three decide what the docs of your users can do to your page:

- `scripts: 'never'`: scripts in pages never run. Without it, a person can allow them, and they run with the rights of your page.
- `external: 'ask'`: pictures and panels from other servers load only after a click.
- `frameSources`: the servers that a web panel in a page may show, without a path: `https://grafana.example.com` or `https://*.example.com`. Without this list, every `https` address is allowed.

The others decide what the person can do:

- `readOnly`: nothing can be changed, and the person sees your reason.
- `shippedTypes`: pages can use `<flow>` and the other types without their files, as long as the docs contain no type file of their own. As soon as there is one type file, `shippedTypes` is not used, and every type needs its file.

## Common mistakes

| What you see | What happened |
|---|---|
| `The editor is already mounted on this page` | One editor per page. Call `await editor.unmount()` first, it also saves what waits. |
| The editor ends in the middle of the window | It fills the element you give it, and your element has no height. |
| `Type <flow> is missing in components/` in place of a diagram | The file of this type is missing, and `shippedTypes` is not set or has no effect, because the docs contain other type files. |
| It worked before the update | Compare `EDITOR_API`. This number goes up with each change that your page has to follow. |

If you only want to show diagrams and not edit them, you do not need any of this: `npm run build:embed` makes one script with the tag `<dyadox-diagram>` (1.3 MB, about 410 KB compressed) and a folder `assets/` next to it, from which it loads the rest when a page needs it, for example Mermaid.

<!-- verify: ignore try.html, app/dist-lib/ -->
