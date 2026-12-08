// Linked diagram elements: a link to a section shows the page and section title on hover, a link to code out of
// the docs ("../src/X.cs#L2") opens the file with the line marked, in a diagram as in the text.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`graphLinks: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  fs.writeFileSync(path.join(h.root, 'Links.md'), '# Links\n\nIm Text: [X.cs](../src/X.cs#L2)\n\n<c4-container>\n  [API](Darstellungen/Diagramme.md#verlinkte-elemente): eins\n  [Code](../src/X.cs#L2-L3): zwei\n  API -> Code\n</c4-container>\n');
  const page = await h.open('#/Links.md', { mode: 'read' });
  // The code lies outside the temporary docs folder: the server's answer comes from here
  await page.route('**/api/code-file**', (r) => r.fulfill({ body: 'line one\nline two\nline three\n', contentType: 'text/plain' }));

  const api = page.locator('a.sd-link', { hasText: 'API' });
  assert.equal(await api.getAttribute('title'), 'Diagramme › Verlinkte Elemente', 'hover shows page and section');
  assert.equal(await api.getAttribute('data-sd-anchor'), 'verlinkte-elemente');

  const code = page.locator('a.sd-link', { hasText: 'Code' });
  assert.equal(await code.getAttribute('data-sd-code'), '../src/X.cs');
  assert.equal(await code.getAttribute('data-sd-lines'), '2-3');
  await code.click();
  const marked = page.locator('.sd-cl-mark');
  await marked.first().waitFor();
  assert.deepEqual((await marked.allInnerTexts()).map((s) => s.trim()), ['line two', 'line three'], 'the linked lines are marked');
  await page.keyboard.press('Escape');

  // The same link in the text (Ctrl + click)
  await page.locator('main .cm-lp-link', { hasText: 'X.cs' }).click({ modifiers: ['ControlOrMeta'] });
  await marked.first().waitFor();
  assert.deepEqual((await marked.allInnerTexts()).map((s) => s.trim()), ['line two'], 'the linked line is marked');
  await page.keyboard.press('Escape');

  // A click on the linked element opens the page at the section
  await api.click();
  await page.waitForURL(/Diagramme\.md/);
  await page.waitForTimeout(500);
  const line = await page.evaluate(`document.querySelector('main .cm-activeLine')?.textContent`);
  assert.match(String(line), /Verlinkte Elemente/, 'the cursor is at the section');
  await page.context().close();
  console.log('graphLinks: ok');
} finally {
  await h.close();
}
