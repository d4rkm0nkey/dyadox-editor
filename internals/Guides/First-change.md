---
title: Run Dyadox from source and make a first change
covers:
  - app/package.json
  - app/scripts/test.mjs
---
# Run Dyadox from source and make a first change

At the end of this page the editor runs from your copy of the code, you have changed how it saves, and you know how to run a single test. It takes about ten minutes. You need Node.js 22.13 or newer (the program itself runs from version 20 on). For the tests with a browser you also need Chromium, Chrome or Edge.

## Start the editor

1. Install the packages. They are only needed for development.

   ```bash
   cd app
   npm install
   ```

2. Copy the example docs, so that you do not change files of the repo while you try things out.

   ```bash
   cp -r ../examples/en/example-docs /tmp/my-docs
   ```

3. Start the development server. Your browser opens, and on the first start Dyadox asks how you want to write. You can change that later.

   ```bash
   DOCS=/tmp/my-docs npm run dev
   ```

When you change a file in `app/src/`, the browser shows it by itself. There is no background process in this mode, so the login described in [Login](../How-it-works/Login.md) does not take place.

## Make saving slow, and watch

Dyadox saves shortly after your last key. Let us stretch this moment until you can see it.

1. Open `app/src/core/store.ts` and find the function that starts the timer for saving:

   ```ts
   saveTimers.set(path, window.setTimeout(() => saveNow(path), 350));
   ```

2. Replace `350` with `3000`.
3. In a second terminal, show the end of a file again and again: `watch -n 0.2 tail -n 3 /tmp/my-docs/Operations.md`
4. Open the page *Operations* in the editor and type something at the end.

The letters are on the screen at once. The file gets them three seconds after your last key. Now type again and close the tab immediately: the text is lost. With 350 milliseconds the same happens, only more rarely. The reason is in [How a keystroke reaches the disk](../How-it-works/Saving.md), together with everything else that can go wrong in this moment.

Undo your change: `git checkout src/core/store.ts`, if you are still in the folder `app/`.

## Run a test

Each test is a small program of its own, without a test framework. So you can start a single one, and it is finished in seconds:

```bash
npm test -- storeRandom      # one test by its name: tests/storeRandom.test.ts
npm test                     # all tests, with lint and the check for texts
```

Two things surprise people here:

- **Tests with a browser use the built app**, not your source. After a change run `npm run build` first, or they test the old version.
- **Without a browser or without a build they are skipped.** The run still ends without an error, and the last lines say how many were not tested.

`npm test` leaves out the accessibility test. Run it with `npm run test:a11y`.

## Where to go from here

- [Add a command with a key](New-command.md) is the smallest real change.
- [Add a diagram type](New-diagram-type.md) needs no code at all.
- [Architecture](../Architecture.md) shows where things are, [Reference](../Reference.md) lists the folders.

Pull requests from outside are not accepted. Issues are welcome, and the license allows you to build your own version. The reasons are in [CONTRIBUTING](https://github.com/d4rkm0nkey/dyadox-editor/blob/main/CONTRIBUTING.md).
