// The board palette shows icons (not icon names as text), groups the types by category and filters by name.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`boardPalette: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const start = fs.readFileSync(path.join(h.root, 'Darstellungen.md'), 'utf8').indexOf('<board');
  const page = await h.open('#/Darstellungen.md');
  await page.evaluate((start) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Darstellungen.md', start } })), start);
  const palette = page.locator('.be .palette');
  await palette.locator('.item').first().waitFor();

  const text = await palette.innerText();
  for (const name of ['panel-top', 'file-code', 'page-list']) assert.ok(!text.includes(name), `no icon name "${name}" as text`);
  assert.ok(await palette.locator('.item svg').count() >= 10, 'entries have icons');
  assert.ok(await palette.locator('.group').count() >= 3, 'entries are grouped under headings');

  await palette.locator('input').fill('karte');
  assert.deepEqual(await palette.locator('.item').allInnerTexts(), ['Karte'], 'search filters by name');
  assert.equal(await palette.locator('.group').count(), 1, 'groups without a match disappear');
  await palette.locator('input').fill('xyz');
  assert.equal(await palette.locator('.item').count(), 0, 'nothing found');
  await page.context().close();
} finally {
  await h.close();
}
console.log('boardPalette: ok');
