// The view (edit, read, text) belongs to the window: switching it in one tab leaves other tabs alone, survives a
// reload of that tab, and new tabs start with the default from the settings. The read view scrolls by keyboard.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`viewMode: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
const url = `${h.base}?ui=de#/Einstieg.md`;
// Pressed button in the group "Ansicht" (de)
const shown = (p: Page) => p.getByRole('group', { name: 'Ansicht' }).locator('[aria-pressed="true"]').innerText();
async function tab(a: Page) {
  const p = await a.context().newPage();
  await p.goto(url);
  await p.locator('main .cm-content').first().waitFor();
  return p;
}
try {
  const a = await h.open('#/Einstieg.md');
  const b = await tab(a);
  await a.getByRole('group', { name: 'Ansicht' }).getByRole('button', { name: 'Lesen', exact: true }).click();
  await a.waitForTimeout(1500);
  assert.equal(await shown(a), 'Lesen');
  assert.equal(await shown(b), 'Bearbeiten', 'the other tab keeps its view');
  await b.reload();
  await b.locator('main .cm-content').first().waitFor();
  assert.equal(await shown(b), 'Bearbeiten', 'switching did not change the default');
  await a.reload();
  await a.locator('main .cm-content').first().waitFor();
  assert.equal(await shown(a), 'Lesen', 'the view survives a reload of its tab');
  // The default from the settings applies to new tabs
  await a.evaluate(() => fetch('/api/prefs?kind=settings', { method: 'POST', body: JSON.stringify({ 'editor.mode': 'raw' }) }));
  assert.equal(await shown(await tab(a)), 'Text');
  assert.equal(await shown(a), 'Lesen');
  await a.context().close();

  // Read view by keyboard: right after opening the page takes the keys, arrows and j/k scroll it (CodeMirror would
  // otherwise move an invisible cursor), Esc goes to the open page in the tree
  const r = await h.open('#/Tastatur.md', { mode: 'read' });
  await r.reload();
  await r.locator('main .cm-content').first().waitFor();
  await r.waitForTimeout(1000);
  const top = () => r.locator('main .cm-scroller').evaluate((el) => el.scrollTop);
  await r.keyboard.press('ArrowDown');
  assert.ok(await top() > 0, 'the arrow scrolls without a click first');
  const before = await top();
  await r.keyboard.press('j');
  assert.ok(await top() > before, 'j scrolls down');
  await r.keyboard.press('k');
  assert.equal(await top(), before, 'k scrolls back up');
  await r.keyboard.press('Escape');
  await r.waitForTimeout(300);
  assert.deepEqual(await r.evaluate(() => [!!document.activeElement?.closest('[data-region="tree"]'), document.activeElement?.textContent?.trim()]), [true, 'Tastatur'], 'Esc focuses the page in the tree');
  await r.context().close();
} finally {
  await h.close();
}
console.log('viewMode: ok');
