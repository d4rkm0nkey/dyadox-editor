// Changes from outside: the open page reports at once and shows the new text, changes to other files
// share a single notice with a count instead of one notice per file.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`outsideChange: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Einstieg.md');
  const toast = page.locator('.toasts .toast');
  for (const f of ['Anpassen.md', 'Bearbeiten.md', 'Befehl.md', 'KI.md', 'Schreiben.md']) {
    fs.appendFileSync(path.join(h.root, f), '\nOutside 1.\n');
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(1500);
  assert.equal(await toast.count(), 1, 'one notice');
  assert.equal(await toast.innerText(), '5 Dateien wurden außerhalb geändert und neu geladen.');

  fs.appendFileSync(path.join(h.root, 'Einstieg.md'), '\nOutside paragraph.\n');
  await page.waitForTimeout(1500);
  assert.equal(await toast.innerText(), 'Einstieg.md wurde außerhalb geändert und neu geladen.');
  assert.ok((await page.locator('main .cm-content').innerText()).includes('Outside paragraph.'), 'the new text is shown');
  await page.context().close();
} finally {
  await h.close();
}
console.log('outsideChange: ok');
