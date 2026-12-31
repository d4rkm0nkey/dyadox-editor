// What diagram types take from the app around them: icons and full screen of <code-file>, the name dialog of an
// editable diagram preview, the status symbols of story cards. Guards moving these behind core/ (plugins
// must not import ui/).
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shownNode, skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`pluginHost: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  // --- <code-file>: icons in head and buttons, the whole file in full screen ------------------------------------------
  fs.writeFileSync(path.join(h.root, 'Code.md'), '# Code\n\n<code-file src="../src/X.cs" lines="2-3"></code-file>\n\n<story-map>\n  Finden:\n    Suchen\n      Volltext [fertig]\n      Filter [risiko]\n</story-map>\n');
  const page = await h.open('#/Code.md', { mode: 'read' });
  await page.route('**/api/code-file**', (r) => r.fulfill({ body: 'line one\nline two\nline three\nline four\n', contentType: 'text/plain' }));
  await page.reload();
  const cf = page.locator('.cf');
  await cf.locator('.cf-tools').waitFor();
  await cf.locator('.cf-tools button svg').nth(1).waitFor(); // icons are drawn after the buttons
  assert.equal(await cf.locator('.cf-name svg').count(), 1, 'the file name has its icon');
  assert.equal(await cf.locator('.cf-tools button svg').count(), 2, 'copy and open have their icons');
  await cf.locator('.cf-tools button').nth(1).click();
  const marked = page.locator('.sd-cl-mark');
  await marked.first().waitFor();
  assert.deepEqual((await marked.allInnerTexts()).map((s) => s.trim()), ['line two', 'line three'], 'full screen marks the embedded lines');
  await page.keyboard.press('Escape');
  await marked.first().waitFor({ state: 'detached' });

  // --- story cards: the status brings its symbol ------------------------------------------------------------------------
  assert.equal(await page.locator('.st.t-done .ic svg').count(), 1, 'done card has its symbol');
  assert.equal(await page.locator('.st.t-risk .ic svg').count(), 1, 'risk card has its symbol');
  await page.context().close();

  // --- editable preview (editor of a whole .viz file): double-click on an element asks for the new name ---------------------------
  const file = path.join(h.root, 'Vorschau.viz');
  fs.writeFileSync(file, '<p>Vorschau</p>\n<flow>\n  Eingang -> Versand\n</flow>\n');
  const ed = await h.open('#/Darstellungen/Diagramme.md');
  await ed.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'viz', file: 'Vorschau.viz' } })));
  // the file holds more than the diagram: the diagram editor offers the whole file, whose preview can be edited
  await ed.getByRole('button', { name: 'Ganze Datei bearbeiten' }).click();
  const node = ed.locator(`main ${shownNode('Versand')}`);
  await node.waitFor();
  await node.dblclick();
  const dialog = ed.getByRole('dialog');
  await dialog.waitFor();
  assert.equal(await dialog.locator('input').first().inputValue(), 'Versand', 'the dialog shows the current name');
  await dialog.locator('input').first().fill('Lager');
  await ed.keyboard.press('Enter');
  await dialog.waitFor({ state: 'detached' });
  await ed.waitForTimeout(1500);
  assert.match(fs.readFileSync(file, 'utf8'), /Eingang -> Lager/, 'the new name lands in the file');
  await ed.context().close();
} finally {
  await h.close();
}
console.log('pluginHost: ok');
