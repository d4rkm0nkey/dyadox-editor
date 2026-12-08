// Timeline editor with the mouse: dragging over an empty track adds a bar over that range, a double-click in the row
// above the lanes adds a milestone; Enter in the name field hands the focus back, so Ctrl+Z undoes at once, and
// after a click on a bar the arrow keys select the neighbour.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`timelineEdit: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Plan.viz');
  fs.writeFileSync(file, '<timeline id="t" year="2026">\n  ◆ Start: Feb\n  == Team ==\n  Alpha: Jan–Feb\n</timeline>\n');
  const page = await h.open('#/Darstellungen/Zeitachse.md');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Plan.viz', start: 0 } })));
  const track = (lane: number) => page.locator(`.te .lane[data-lane="${lane}"] .track`);
  await track(0).waitFor();
  const saved = async (re: RegExp, msg: string) => {
    for (let i = 0; i < 40 && !re.test(fs.readFileSync(file, 'utf8')); i++) await page.waitForTimeout(100);
    assert.match(fs.readFileSync(file, 'utf8'), re, msg);
  };
  // x in the middle of month m (1 = January) of 2026
  const monthX = async (lane: number, m: number) => { const b = (await track(lane).boundingBox())!; return { x: b.x + ((m - 0.5) / 12) * b.width, y: b.y + b.height / 2 }; };

  // Drag from April to June in the lane: a bar over April–June
  const a = await monthX(0, 4), b = await monthX(0, 6);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  await saved(/== Team ==\n {2}Alpha: Jan–Feb\n {2}[^\n]+: Apr–Jun\n/, 'the drawn bar covers the dragged months');

  // Double-click in the row above the lanes: a milestone in September (later than 900 ms, so each edit is its own undo step)
  await page.waitForTimeout(1000);
  const sep = await monthX(-1, 9);
  await page.mouse.dblclick(sep.x, sep.y);
  await saved(/◆ [^\n]+: Sep\n/, 'double-click in the row "All" adds a milestone');

  // Enter in the name field gives the focus back to the canvas, so Ctrl+Z undoes the rename at once
  await page.waitForTimeout(1000);
  await page.keyboard.type('Review');
  await page.keyboard.press('Enter');
  await saved(/◆ Review: Sep\n/, 'the name is saved');
  assert.ok(await page.evaluate(() => document.activeElement?.matches('.te .canvas')), 'the canvas has the focus after Enter');
  await page.keyboard.press('Control+z');
  await saved(/◆ (?!Review)[^\n]+: Sep\n/, 'Ctrl+Z right after Enter undoes the rename');

  // Click on a bar while the name field has the focus, then the arrow keys move the selection
  await page.locator('.te .panel input').first().click();
  await page.locator('.te .bar[data-i]', { hasText: 'Alpha' }).click();
  await page.locator('.te .bar.sel', { hasText: 'Alpha' }).waitFor({ state: 'attached', timeout: 3000 });
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(200);
  assert.ok(!(await page.locator('.te .bar.sel', { hasText: 'Alpha' }).count()), 'ArrowRight after a click selects the neighbour');
  console.log('timelineEdit ok');
} finally {
  await h.close();
}
