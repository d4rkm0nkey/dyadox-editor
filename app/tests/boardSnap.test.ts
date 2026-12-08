// Board editor: a dragged tile snaps to the edges and centres of its neighbours and shows a guide line;
// dragging does not select text. The pure snap function first, then the editor in a headless Chromium.
import assert from 'node:assert/strict';
import path from 'node:path';
import { snapToNeighbours } from '../src/editors/snap';
import { skipReason, startHarness } from './a11y/harness';

const other = { x: 100, y: 100, w: 200, h: 100 };
assert.deepEqual(snapToNeighbours({ x: 104, y: 300, w: 50, h: 50 }, [other]), { dx: -4, dy: 0, x: 100, y: undefined }, 'left edge to left edge');
assert.deepEqual(snapToNeighbours({ x: 400, y: 128, w: 50, h: 50 }, [other]), { dx: 0, dy: -3, x: undefined, y: 150 }, 'middle to middle');
assert.deepEqual(snapToNeighbours({ x: 307, y: 300, w: 50, h: 50 }, [other]), { dx: 0, dy: 0, x: undefined, y: undefined }, 'beyond 6 px nothing snaps');

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`boardSnap: browser part skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Darstellungen/Bausteine.md');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Darstellungen/Bausteine/lagebild.viz', start: 0 } })));
  const item = (id: string) => page.locator(`.be .board-item[data-key="${id}"]`);
  await item('k2').waitFor();
  const a = (await item('k1').boundingBox())!;
  const b = (await item('k2').boundingBox())!;

  // Dragging over the text of a tile selects nothing
  await page.mouse.move(a.x + 5, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width - 5, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
  assert.equal(await page.evaluate(() => String(getSelection())), '', 'dragging over a tile selects no text');

  // Grab k2 by its bar and drop it so that its left edge lies 4 px right of k1's left edge, below k1
  await item('k2').hover();
  const bar = (await item('k2').locator('.bi-bar').boundingBox())!;
  const gx = bar.x + 20, gy = bar.y + bar.height / 2;
  await page.mouse.move(gx, gy);
  await page.mouse.down();
  const tx = gx + (a.x + 4 - b.x), ty = gy + (a.y + a.height + 60 - b.y);
  await page.mouse.move((gx + tx) / 2, (gy + ty) / 2, { steps: 5 });
  await page.mouse.move(tx, ty, { steps: 5 });
  const guide = page.locator('.be .board .guide.gx');
  assert.equal(await guide.count(), 1, 'a vertical guide shows while dragging');
  assert.equal(Math.round((await guide.boundingBox())!.x), Math.round(a.x), 'the guide lies on the left edge of k1');
  assert.equal(await page.evaluate(() => String(getSelection())), '', 'dragging selects no text');
  await page.mouse.up();
  assert.equal(await guide.count(), 0, 'the guide goes away on release');
  assert.equal(Math.round((await item('k2').boundingBox())!.x), Math.round(a.x), 'k2 snapped to the left edge of k1');
  await page.context().close();
} finally {
  await h.close();
}
console.log('boardSnap: ok');
