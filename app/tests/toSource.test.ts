// Mod+J switches between the visual side and the source in every editor that has both: graph, board and timeline
// (canvas ↔ source below), the properties editor (preview ↔ source, or preview ↔ fields for types without text inside
// the tag) and the HTML editor (preview ↔ code). Runs the built app in a headless Chromium; skipped without it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`toSource: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
fs.writeFileSync(path.join(h.root, 'Jump.md'), '# Jump\n\n<columns>\n  <div>Links</div>\n  <div>Rechts</div>\n</columns>\n\n<kpi label="Umsatz" value="12"></kpi>\n\n<timeline year="2026">\n  Alpha: Jan–Feb\n</timeline>\n\n<c4-context>\n  A -> B\n</c4-context>\n');
fs.writeFileSync(path.join(h.root, 'Frei.viz'), '<div class="hallo">Hallo</div>\n');
const text = fs.readFileSync(path.join(h.root, 'Jump.md'), 'utf8');

/** Where the focus is: 'source' (a code editor), 'fields' (a panel field) or 'visual' (canvas or preview). */
const where = (page: Page) => page.evaluate(() => {
  const a = document.activeElement;
  if (!a || a === document.body) return 'none';
  if (a.closest('.cm-content')) return 'source';
  if (a.closest('[data-region="panel"]')) return 'fields';
  return a.closest('[data-focus-default]') ? 'visual' : `other ${a.className}`;
});

const page = await h.open('#/Jump.md');
const editors: [string, () => Promise<void>, string][] = [
  ['columns (properties)', () => page.evaluate((s) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Jump.md', start: s } })), text.indexOf('<columns>')), '.pe'],
  ['timeline', () => page.evaluate((s) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Jump.md', start: s } })), text.indexOf('<timeline')), '.te'],
  ['graph', () => page.evaluate((s) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Jump.md', start: s } })), text.indexOf("<c4-context>")), '.ge'],
  ['html', () => page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'viz', file: 'Frei.viz' } }))), '.he'],
];
try {
  for (const [name, open, root] of editors) {
    await page.goto(`${h.base}?ui=de#/Jump.md`);
    await page.locator('main .cm-content').first().waitFor();
    await open();
    await page.locator(root).waitFor();
    await page.waitForTimeout(600);
    assert.equal(await where(page), 'source', `${name}: opens in the source`);
    await page.keyboard.press('Control+j');
    await page.waitForTimeout(200);
    assert.equal(await where(page), 'visual', `${name}: Mod+J goes to the visual side`);
    await page.keyboard.press('Control+j');
    await page.waitForTimeout(200);
    assert.equal(await where(page), 'source', `${name}: Mod+J goes back to the source`);
  }

  // A type without text inside the tag: between the preview and the fields
  await page.goto(`${h.base}?ui=de#/Jump.md`);
  await page.locator('main .cm-content').first().waitFor();
  await page.evaluate((s) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Jump.md', start: s } })), text.indexOf('<kpi'));
  await page.locator('.pe').waitFor();
  await page.waitForTimeout(600);
  assert.equal(await page.locator('.pe .src').count(), 0, 'kpi: no source pane');
  await page.keyboard.press('Control+j');
  assert.equal(await where(page), 'visual', 'kpi: Mod+J goes to the preview');
  await page.keyboard.press('Control+j');
  assert.equal(await where(page), 'fields', 'kpi: Mod+J goes to the fields');
  console.log('toSource ok');
} finally {
  await h.close();
}
