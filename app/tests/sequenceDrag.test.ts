// Editing the sequence in the properties editor changes one line: a message dragged below another moves its line,
// a participant dragged onto another column gets a declaration in front, a double-click edits a message label.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Locator } from 'playwright';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`sequenceDrag: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Darstellungen/Sequenz.md');
  const file = path.join(h.root, 'Order.viz');
  fs.writeFileSync(file, '<sequence numbered="yes">\n  Shop -> API: reserve\n  opt: in stock\n    API -> DB: read\n  end\n  API --> Shop: ok\n</sequence>\n');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Order.viz', start: 0 } })));
  const saved = async (re: RegExp, msg: string) => {
    for (let i = 0; i < 40 && !re.test(fs.readFileSync(file, 'utf8')); i++) await page.waitForTimeout(100);
    assert.match(fs.readFileSync(file, 'utf8'), re, msg);
  };
  // the preview draws again right after opening: wait until the element stays
  const box = async (l: Locator) => {
    let b = await l.boundingBox();
    for (let i = 0; i < 20 && !b; i++) { await page.waitForTimeout(100); b = await l.boundingBox(); }
    return b!;
  };
  const drag = async (from: Locator, to: { x: number; y: number }) => {
    const a = await box(from);
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  };
  const seq = page.locator('.pe .pv sd-sequence');
  const msg = (line: number) => seq.locator(`g.msg[data-line="${line}"]`);
  await msg(5).waitFor();

  // the reply goes into the frame, below "read": its line moves in front of "end", which stays
  const read = await box(msg(3).locator('.m-line'));
  await drag(msg(5).locator('.m-line'), { x: read.x + read.width / 2, y: read.y + 12 });
  await saved(/ {4}API -> DB: read\n {2}API --> Shop: ok\n {2}end\n<\/sequence>/, 'the message moved into the frame');

  // DB dragged onto the first column: a line "DB" in front of the first message
  const shop = await box(seq.locator('g[data-p="0"] .p-box').first());
  await drag(seq.locator('g[data-p="2"] .p-box').first(), { x: shop.x + shop.width / 2, y: shop.y + shop.height / 2 });
  await saved(/<sequence numbered="yes">\n {2}DB\n {2}Shop -> API: reserve\n/, 'DB comes first');

  // double-click on the label, a new text, Enter
  await msg(2).locator('foreignObject').dblclick();
  await seq.locator('input.m-edit').fill('reserve items');
  await page.keyboard.press('Enter');
  await saved(/\n {2}Shop -> API: reserve items\n/, 'the label is changed');
  console.log('sequenceDrag: ok');
} finally {
  await h.close();
}
