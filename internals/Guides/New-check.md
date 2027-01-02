---
title: Add a rule to dyadox check
covers:
  - app/server/check.ts
  - app/server/changed.ts
  - app/server/report.ts
---
# Add a rule to `dyadox check`

A rule is a loop that looks at the text of a page and adds findings to a list. Everything after that exists already: the output for people, the formats for GitLab and GitHub, the answer for AI agents. In this guide you add a rule that reports pictures without a description, `![](map.png)`. Such a rule does not exist in Dyadox, so you can try it.

## Where a rule belongs

Ask who should see the mistake:

| The mistake is | Put the rule into | Then it is shown |
|---|---|---|
| in the shorthand of a diagram | the parser of the type, for boxes and arrows `parseGraph` in [model.ts](../../app/src/plugins/graph/model.ts) | in the diagram in the editor, and by `check` |
| a wrong link | [linkCheck.ts](../../app/src/core/linkCheck.ts) | in the editor and by `check` |
| a tag or an attribute | [checkComponents.ts](../../app/server/checkComponents.ts) | only by `check` |
| in the front matter or about a status | [checkPages.ts](../../app/server/checkPages.ts) | only by `check` |
| in the text | a function of its own, called in `runCheck` in [check.ts](../../app/server/check.ts) | only by `check` |

## Steps

1. In `runCheck` in `app/server/check.ts`, find the loop over the pages with `hardWraps`. Add this to it, and import `maskCode` from `./checkComponents` and `lineCol` from `../src/core/linkCheck`:

   ```ts
   for (const m of maskCode(text).matchAll(/!\[\s*\]\(/g)) {
     issues.push({ file, ...lineCol(text, m.index), severity: 'warning', code: 'image-text', message: t('cli.checkImageText') });
   }
   ```

2. Add the message in `app/src/core/i18n/messages/cli.ts`, in both languages:

   ```ts
   checkImageText: 'Picture without a description – write what it shows between the brackets',
   checkImageText: 'Bild ohne Beschreibung – zwischen den Klammern sagen, was es zeigt',
   ```

3. Add a case to [check.test.ts](../../app/tests/check.test.ts). The second picture is in inline code and must not be reported:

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

## What you have to decide

**The severity.** Only an `error` lets a pipeline fail. A new error breaks the pipelines of docs that were fine yesterday, so take it only if the page is really broken. Something a person can judge differently is a `warning`. `info` means that nothing is wrong, but there is something to do. One place cannot choose: what `parseGraph` reports about boxes and arrows is always an error. A warning about a diagram has to come from `validate` and set `severity: 'warning'`. For boxes and arrows, `check` has its own `validate` in [checkComponents.ts](../../app/server/checkComponents.ts). One in `plugins.ts` is only seen by the editor.

**The code**, here `image-text`. It is a fixed English word. Reports in GitLab and GitHub recognize a finding by it, so do not change it later. GitLab also looks at the message: if you reword it, old findings appear as new ones.

**Code examples.** Without `maskCode` the rule reports every example in a code block. It replaces code by spaces of the same length, so the position you find in it is right for the real text.

**Rules about two pages.** `check --changed` in a pull request reads all pages but reports only some: the changed ones, and those that contain the name of a changed file. Only a change to a diagram type makes it report all pages. If your rule finds a mistake in page A because page B has changed, and A does not name B, nobody sees it there. A full check finds it.

AI agents need nothing more. The MCP server runs the same rules after each page an agent writes, and sends the findings back with its answer.

## Common mistakes

| What you see | What happened |
|---|---|
| The finding is some lines too high or too low | You searched in a text from which something was removed. Use `maskCode`, which keeps the length. |
| Every page is reported with `--changed` or for a single file | You loop over all texts. Use the list `only`, as the loop with `hardWraps` does. |
| The i18n test fails | The English message is missing, or there is German text in the code. |
| `npm run typecheck` says that a property is missing in `cli.ts` | The German message is missing. The i18n test does not notice this. |

<!-- verify: ignore checkImageText, cli.checkImageText, image-text -->
