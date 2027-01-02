// Text from the docs that the app puts into its own HTML stays text: in a folder without permission it must not run code.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`docsAsText: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
const evil = "<img src=x onerror='window.ranFromDocs = true'>";
const inAttr = evil.replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ran = async (page: Page) => { await page.waitForTimeout(300); return page.evaluate(() => (window as { ranFromDocs?: boolean }).ranFromDocs); };
try {
  // The bar of an element in the board editor: its ID
  const board = `# Board\n\n<board>\n  <card id="${evil}" title="A">One</card>\n  <card id="plain" title="B">Two</card>\n</board>\n`;
  fs.writeFileSync(path.join(h.root, 'Board.md'), board);
  let page = await h.open('#/Board.md');
  await page.evaluate((start) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Board.md', start } })), board.indexOf('<board'));
  const names = page.locator('.bi-name');
  await names.first().waitFor();
  const labels = await names.allTextContents();
  assert.ok(labels.some((l) => l.endsWith(` · ${evil}`)), `the ID is shown as written: ${JSON.stringify(labels)}`);
  assert.ok(labels.some((l) => l.endsWith(' · plain')));
  assert.equal(await ran(page), undefined, 'nothing from the ID ran');
  await page.context().close();

  // The unit of a bar chart: next to the bar, and in the tooltip of a column
  for (const form of ['bars', 'columns']) {
    fs.writeFileSync(path.join(h.root, 'Bars.md'), `# Bars\n\n<bars form="${form}" unit="${inAttr}">\n  A: 3\n  B: 5\n</bars>\n`);
    for (const mode of ['read', 'edit'] as const) {
      page = await h.open('#/Bars.md', { mode });
      const group = page.locator('.bc .grp').first();
      await group.hover();
      await page.locator('.sd-tip:visible').first().waitFor();
      const shown = await page.locator(form === 'bars' ? '.bc .val' : '.sd-tip:visible').first().textContent();
      assert.ok(shown!.includes(evil), `${form}, ${mode}: the unit is shown as written: ${shown}`);
      assert.equal(await ran(page), undefined, `${form}, ${mode}: nothing from the unit ran`);
      await page.context().close();
    }
  }
} finally {
  await h.close();
}
console.log('docsAsText: ok');
