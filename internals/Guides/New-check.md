---
title: Add a rule to dyadox check
covers:
  - app/server/check.ts
  - app/src/core/problems.ts
  - app/server/changed.ts
  - app/server/report.ts
---
# Add a rule to `dyadox check`

A rule is a function that gets the text of a page and returns what is wrong in it. Everything after that exists already: the mark in the editor, the output for people, the formats for GitLab and GitHub, the answer for AI agents. In this guide you add a rule that reports pictures without a description, `![](map.png)`. Such a rule does not exist in Dyadox, so you can try it.

## Where a rule belongs

Ask what the rule has to know:

| The mistake is | Put the rule into | Then it is shown |
|---|---|---|
| in the shorthand of a diagram | the parser of the type, for boxes and arrows `parseGraph` in [model.ts](../../app/src/plugins/graph/model.ts) | in the editor, in the drawing and by `check` |
| a wrong link | [linkCheck.ts](../../app/src/core/linkCheck.ts) | in the editor and by `check` |
| a tag or an attribute | `tagProblems` in [problems.ts](../../app/src/core/problems.ts) | in the editor and by `check` |
| in the text of one page | a function of its own in `app/src/core/`, as in this guide | in the editor and by `check` |
| about a status, a number or several pages | [checkPages.ts](../../app/server/checkPages.ts) | only by `check` |

## Steps

1. Write the rule in a new file, `app/src/core/imageText.ts`. It returns the characters to mark as positions in the text:

   ```ts
   // Pictures without a description, for `dyadox check` and the marks while writing.
   import { maskCode, type Problem } from './problems';
   import { t } from './i18n';

   export function imageTextProblems(text: string): Problem[] {
     return [...maskCode(text).matchAll(/!\[\s*\]/g)].map((m) => ({
       from: m.index, to: m.index + m[0].length,
       severity: 'warning', code: 'image-text', message: t('core.imageText'),
     }));
   }
   ```

2. Add the message in `app/src/core/i18n/messages/core.ts`, in both languages:

   ```ts
   imageText: 'Picture without a description – write what it shows between the brackets',
   imageText: 'Bild ohne Beschreibung – zwischen den Klammern sagen, was es zeigt',
   ```

3. Call it for `check`. In `runCheck` in [check.ts](../../app/server/check.ts), extend the loop over `detailsProblems`, which turns positions into lines:

   ```ts
   for (const p of [...detailsProblems(text), ...imageTextProblems(text)]) issues.push({ … });
   ```

4. Call it for the editor. In `pageChecks` in [editors/problems.ts](../../app/src/editors/problems.ts), add it to the list:

   ```ts
   now: (text) => [...frontmatterProblems(text), ...tagProblems(text, docTypes), ...detailsProblems(text), ...imageTextProblems(text)],
   ```

5. Add a case to [check.test.ts](../../app/tests/check.test.ts). The second picture is in inline code and must not be reported:

   ```ts
   assert.deepEqual(codes(doc({ 'A.md': '# A\n\n![](https://example.com/a.png)\n\n`![](b.png)`\n' })), ['A.md:3 image-text']);
   ```

## Check

```bash
npm run typecheck
npm test -- check i18n
npx tsx server/cli.ts check /tmp/my-docs
```

With `npx tsx server/cli.ts` the command runs from your source, without a build. In a folder with such a picture it prints:

```text
README.md:3:1  Warning  Picture without a description – write what it shows between the brackets

1 warning in 1 file
```

Then run `npm run dev` and open a page with such a picture in the view *Text*. The brackets have a yellow wavy line.

## What you have to decide

**The severity.** Only an `error` lets a pipeline fail. A new error breaks the pipelines of docs that were fine yesterday, so take it only if the page is really broken. Something a person can judge differently is a `warning`. `info` means that nothing is wrong, but there is something to do. What `parseGraph` reports about boxes and arrows is also shown in the drawing as an error. So a warning about them belongs in `graphProblems` next to it, with `severity: 'warning'`. The typo in a kind is an example.

**The code**, here `image-text`. It is a fixed English word. Reports in GitLab and GitHub recognize a finding by it, so do not change it later. GitLab also looks at the message: if you reword it, old findings appear as new ones.

**The repair.** If it is clear what was meant, give the problem a `suggestion` for the output of `check` and a `fix` for the button in the editor. In the shorthand of a diagram, `span` and `fix` of a `LineProblem` ([registry.ts](../../app/src/core/registry.ts)) are enough. Offer it only if you are sure, because people click without reading.

**Code examples.** Without `maskCode` the rule reports every example in a code block. It replaces code by spaces of the same length, so the position you find in it is right for the real text.

**Rules about two pages.** `check --changed` in a pull request reads all pages but reports only some: the changed ones, and those that contain the name of a changed file. Only a change to a diagram type makes it report all pages. If your rule finds a mistake in page A because page B has changed, and A does not name B, nobody sees it there. A full check finds it.

AI agents need nothing more. The MCP server runs the same rules after each page an agent writes, and sends the findings back with its answer.

## Common mistakes

| What you see | What happened |
|---|---|
| The finding is some lines too high or too low | You searched in a text from which something was removed. Use `maskCode`, which keeps the length. |
| `check` reports the mistake, but the editor marks nothing | The rule is missing in `pageChecks`. Or the page shows something drawn there: look at it in the view *Text*. |
| A rule in `checkPages.ts` reports every page with `--changed` or for a single file | You loop over all texts. Ask `report(file)` first, as the other rules there do. |
| The i18n test fails | The English message is missing, or there is German text in the code. |
| `npm run typecheck` says that a property is missing in `core.ts` | The German message is missing. The i18n test does not notice this. |

<!-- verify: ignore app/src/core/imageText.ts, imageTextProblems, core.imageText, imageText, image-text -->
