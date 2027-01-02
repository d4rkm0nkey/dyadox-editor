// Gantt chart (<gantt>) in the editor: the timeline editor with an axis in days. Dragging over an empty row adds a bar over
// those days, moving and resizing snap to days, Alt+arrow moves by a day, with Shift by a week.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`ganttEdit: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Sprint.viz');
  // from/to keep the axis still: 28 days from Monday 1 March 2027
  fs.writeFileSync(file, '<gantt id="g" year="2027" from="2027-03-01" to="2027-03-28" today="off">\n  == Team ==\n  Alpha: 2 Mar – 4 Mar\n  Beta: 9 Mar – 10 Mar\n</gantt>\n');
  const page = await h.open('#/Darstellungen/Zeitachse.md');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Sprint.viz', start: 0 } })));
  page.setDefaultTimeout(5000);
  const track = page.locator('.te .lane[data-lane="0"] .track');
  await track.waitFor();
  const saved = async (re: RegExp, msg: string) => {
    for (let i = 0; i < 40 && !re.test(fs.readFileSync(file, 'utf8')); i++) await page.waitForTimeout(100);
    assert.match(fs.readFileSync(file, 'utf8'), re, msg);
  };
  // short bars have their name beside them, so they are found by their place in the text
  const bar = (item: string) => page.locator(`.te .bar[data-i="${item === 'Alpha' ? 0 : 1}"]`);
  /** Middle of day d of March in the row of an item (or below all rows) */
  const dayAt = async (d: number, item?: string) => {
    const b = (await track.boundingBox())!;
    const r = item ? (await bar(item).boundingBox())! : null;
    return { x: b.x + ((d - 0.5) / 28) * b.width, y: r ? r.y + r.height / 2 : b.y + b.height - 3 };
  };
  const drag = async (a: { x: number; y: number }, b: { x: number; y: number }) => {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(1000); // each edit its own undo step
  };
  const rows = await page.locator('.te .bar[data-i]').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  assert.equal(new Set(rows).size, 2, 'every task has a row of its own');

  await drag(await dayAt(3, 'Alpha'), await dayAt(5, 'Alpha'));
  await saved(/Alpha: 4 Mar – 6 Mar\n/, 'moved by two days without Shift');

  const beta = (await bar('Beta').boundingBox())!;
  const right = await dayAt(12, 'Beta');
  await drag({ x: beta.x + beta.width - 2, y: beta.y + beta.height / 2 }, { x: right.x + 12, y: right.y });
  await saved(/Beta: 9 Mar – 12 Mar\n/, 'the right edge snaps to the end of a day');

  await drag(await dayAt(16), await dayAt(19));
  await saved(/\n {2}Neue Aufgabe \[planned\]: 16 Mar – 19 Mar\n/, 'a new task over the dragged days, its status in the language of the block');

  await bar('Alpha').click();
  await page.keyboard.press('Alt+ArrowRight');
  await saved(/Alpha: 5 Mar – 7 Mar\n/, 'Alt+arrow: one day');
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await saved(/Alpha: 12 Mar – 14 Mar\n/, 'with Shift one week');
  assert.ok(await page.locator('.te .panel input[type="date"]').count(), 'the panel shows days');
  console.log('ganttEdit ok');
} finally {
  await h.close();
}
