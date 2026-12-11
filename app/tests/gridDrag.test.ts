// Dragging in the editor of the grid views changes one line: a Kanban card into another column (its status tag),
// a story into another step and release (the line moves there), a matrix point (its two numbers).
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Locator } from 'playwright';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`gridDrag: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Darstellungen/Planung.md');
  /** Opens `text` as its own .viz file in the type's editor and returns a check for the saved file. */
  const open = async (name: string, text: string) => {
    const file = path.join(h.root, name);
    fs.writeFileSync(file, text);
    await page.evaluate((f) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: f, start: 0 } })), name);
    return async (re: RegExp, msg: string) => {
      for (let i = 0; i < 40 && !re.test(fs.readFileSync(file, 'utf8')); i++) await page.waitForTimeout(100);
      assert.match(fs.readFileSync(file, 'utf8'), re, msg);
    };
  };
  const drag = async (from: Locator, to: { x: number; y: number }) => {
    const a = await center(from);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  };
  // the preview draws again right after opening: wait until the element stays
  const center = async (l: Locator) => {
    let b = await l.boundingBox();
    for (let i = 0; i < 20 && !b; i++) { await page.waitForTimeout(100); b = await l.boundingBox(); }
    return { x: b!.x + b!.width / 2, y: b!.y + b!.height / 2 };
  };

  // Kanban: the card moves to "done", only its tag changes; the editor shows no button leading to itself
  let saved = await open('Board.viz', '<kanban columns="todo, doing, done">\n  Plan [todo]\n  Tests [doing] @anna: waits\n</kanban>\n');
  const card = page.locator('.pe .pv .st', { hasText: 'Tests' });
  await card.waitFor();
  assert.equal(await page.locator('.pe .pv .sd-edit-btn').count(), 0, 'no edit button inside the own editor');
  await drag(card, await center(page.locator('.pe .pv .col[data-drop="done"]')));
  await saved(/\n {2}Tests \[done\] @anna: waits\n/, 'the card is in the column "done"');

  // Story map: "Filter" moves to the step "Pay" in the release "mvp"; the line moves there
  saved = await open('Map.viz', '<story-map>\n  Find:\n    Search\n      Full text [mvp]\n      Filter [r2]\n  Buy:\n    Pay\n      PayPal [r2]\n</story-map>\n');
  const story = page.locator('.pe .pv .st', { hasText: 'Filter' });
  await story.waitFor();
  await drag(story, await center(page.locator('.pe .pv .cell[data-drop="mvp"][data-step="6"]')));
  await saved(/Search\n {6}Full text \[mvp\]\n {2}Buy:\n {4}Pay\n {6}PayPal \[r2\]\n {6}Filter \[mvp\]\n/, 'the story moved to "Pay" in "mvp"');

  // Matrix: dragging the point to the top right corner gives 10 and 10
  saved = await open('Matrix.viz', '<matrix x="Effort" y="Value">\n  Upload [r2]: 3; 4 – soon\n</matrix>\n');
  const point = page.locator('.pe .pv g[data-line="1"] circle');
  await point.waitFor();
  // far beyond the top right corner: the values stop at the maximum
  const c = await center(page.locator('.pe .pv sd-matrix svg'));
  await drag(point, { x: c.x + 2000, y: c.y - 2000 });
  await saved(/\n {2}Upload \[r2\]: 10; 10 – soon\n/, 'the point has the values of the corner');
  console.log('gridDrag: ok');
} finally {
  await h.close();
}
