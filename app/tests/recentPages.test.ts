// Without a page to open (no home page) the app shows the recently opened pages as cards with a preview. The most
// recent one has the focus: arrows choose, Enter opens, Esc goes to the page tree.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`recentPages: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/KI.md');
  for (const f of ['Bearbeiten.md', 'Einstieg.md']) {
    await page.evaluate((x) => { location.hash = `#/${x}`; }, f);
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(1500); // preferences are saved with a short delay
  fs.rmSync(path.join(h.root, 'README.md'));
  await page.goto(`${h.base}?ui=de`);
  const cards = page.locator('.recent .card');
  await cards.first().waitFor();
  assert.deepEqual((await cards.locator('.title').allInnerTexts()).slice(0, 3), ['Einstieg', 'Bearbeiten', 'KI'], 'most recent first');
  assert.ok((await cards.first().locator('.summary').innerText()).length > 20, 'card shows a preview of the page');
  await page.waitForFunction(() => document.activeElement?.classList.contains('card'));
  assert.equal(await page.evaluate(() => document.activeElement?.querySelector('.title')?.textContent), 'Einstieg', 'the most recent page has the focus');

  await page.keyboard.press('ArrowRight');
  assert.equal(await page.evaluate(() => document.activeElement?.querySelector('.title')?.textContent), 'Bearbeiten', 'arrow moves to the next card');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement?.closest('[data-region]')?.getAttribute('data-region')), 'tree', 'Esc goes to the page tree');

  await cards.nth(1).focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => location.hash === '#/Bearbeiten.md');
  await page.locator('main .cm-content').first().waitFor();
  await page.context().close();
} finally {
  await h.close();
}
console.log('recentPages: ok');
