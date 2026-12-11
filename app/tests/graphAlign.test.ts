// Graph editor: align and distribute the selected elements, and alignment guides while dragging.
// The pure function first, then the editor in a headless Chromium (skipped without Chromium or dist/).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { arrange } from '../src/core/snap';
import { shownNode, skipReason, startHarness } from './a11y/harness';

const boxes = [{ id: 'a', x: 10, y: 0, w: 40, h: 20 }, { id: 'b', x: 30, y: 50, w: 80, h: 20 }, { id: 'c', x: 0, y: 200, w: 60, h: 40 }];
assert.deepEqual(arrange(boxes, 'left'), { a: { x: 0, y: 0 }, b: { x: 0, y: 50 } }, 'left: to the leftmost edge, unchanged ones left out');
assert.deepEqual(arrange(boxes, 'right'), { a: { x: 70, y: 0 }, c: { x: 50, y: 200 } }, 'right: to the rightmost edge');
assert.deepEqual(arrange(boxes, 'center'), { a: { x: 35, y: 0 }, b: { x: 15, y: 50 }, c: { x: 25, y: 200 } }, 'centre of the bounding box');
assert.deepEqual(arrange(boxes, 'bottom'), { a: { x: 10, y: 220 }, b: { x: 30, y: 220 } }, 'bottom');
assert.deepEqual(arrange(boxes, 'spreadY'), { b: { x: 30, y: 100 } }, 'equal gaps between the outermost two');
assert.deepEqual(arrange(boxes.slice(0, 2), 'spreadX'), {}, 'distributing needs three');

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`graphAlign: browser part skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Align.viz');
  fs.writeFileSync(file, '<flow id="a">\n  Eins\n  Zwei\n  Drei\n</flow>\n');
  fs.mkdirSync(path.join(h.root, 'Align'));
  fs.writeFileSync(path.join(h.root, 'Align/layout.json'), JSON.stringify({ a: { Eins: { x: 16, y: 16 }, Zwei: { x: 120, y: 100 }, Drei: { x: 60, y: 300 } } }));
  const page = await h.open('#/Darstellungen/Diagramme.md');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Align.viz', start: 0 } })));
  const node = (id: string) => page.locator(shownNode(id));
  await node('Drei').waitFor();
  type Pos = Record<string, { x: number; y: number }>;
  const layout = (): Pos | null => {
    try { return JSON.parse(fs.readFileSync(path.join(h.root, 'Align/layout.json'), 'utf8')).a; } catch { return null; } // still being written
  };
  // Under load the editor saves and redraws later than usual, and while it redraws the shown drawing is briefly
  // hidden (shownNode finds nothing): every step waits for the state it expects instead of a fixed time.
  const until = async <T>(get: () => T | Promise<T>, ok: (v: T) => boolean, ms = 15000): Promise<T> => {
    const end = Date.now() + ms;
    let v = await get();
    while (!ok(v) && Date.now() < end) { await page.waitForTimeout(100); v = await get(); }
    return v;
  };
  /** Box of an element once the drawing stands still: visible and in the same place twice in a row. */
  const steadyBox = async (id: string) => {
    let prev: { x: number; y: number } | null = null;
    const b = await until(async () => {
      const now = await node(id).boundingBox();
      const same = now && prev && now.x === prev.x && now.y === prev.y ? now : null;
      prev = now;
      return same;
    }, (v) => v !== null);
    assert.ok(b, `${id} is shown`);
    return b;
  };

  // Select all three and align them left with the button in the side panel
  await node('Eins').click();
  await node('Zwei').click({ modifiers: ['Shift'] });
  await node('Drei').click({ modifiers: ['Shift'] });
  await page.locator('.ge button[aria-label^="Align left"], .ge button[aria-label^="Links ausrichten"]').click();
  let pos = (await until(layout, (p) => p?.Zwei.x === 16))!;
  assert.deepEqual([pos.Eins.x, pos.Zwei.x, pos.Drei.x], [16, 16, 16], 'aligned on the left edge of the leftmost');
  assert.deepEqual([pos.Eins.y, pos.Zwei.y, pos.Drei.y], [16, 100, 300], 'heights unchanged');

  // Alt+Shift+V distributes vertically: equal gaps between the outermost two
  await page.keyboard.press('Alt+Shift+V');
  pos = (await until(layout, (p) => !!p && Math.abs(p.Zwei.y - 158) <= 1))!;
  assert.ok(Math.abs(pos.Zwei.y - 158) <= 1, `Zwei in the middle (${pos.Zwei.y})`);

  // Dragging Eins a little to the right shows a guide on the left edge of the others and snaps back to it
  await node('Eins').click(); // select it alone, otherwise all three move (click waits until Eins is shown)
  const selected = page.locator('.sd-graph:not([style*="visibility: hidden"]) .sd-node.sd-selected');
  await until(async () => [await selected.count(), await selected.getAttribute('data-id').catch(() => null)], ([n, id]) => n === 1 && id === 'Eins');
  const z = await steadyBox('Zwei'), b = await steadyBox('Eins');
  const gx = b.x + b.width * 0.3, gy = b.y + b.height * 0.3; // away from the connect handles
  await page.mouse.move(gx, gy);
  await page.mouse.down();
  await page.mouse.move(gx + 3, gy + 15, { steps: 4 });
  await page.mouse.move(gx + 3, gy + 30, { steps: 4 });
  const guide = page.locator('.ge .sd-guide-x');
  // Under load the queued pointer moves are still being handled: wait until the guide has settled
  const gb = await until(() => guide.boundingBox(), (g) => !!g && Math.abs(g.x - z.x) <= 1);
  assert.equal(await guide.count(), 1, 'a vertical guide shows while dragging');
  assert.ok(gb && Math.abs(gb.x - z.x) <= 1, 'the guide lies on the left edge of Zwei');
  await page.mouse.up();
  await guide.waitFor({ state: 'detached', timeout: 3000 });
  assert.equal(await guide.count(), 0, 'the guide goes away on release');
  pos = (await until(layout, (p) => !!p && p.Eins.y > 16))!;
  assert.equal(pos.Eins.x, 16, 'Eins snapped to the left edge');
  assert.ok(pos.Eins.y > 16, 'and moved down');
  await page.context().close();
} finally {
  await h.close();
}
console.log('graphAlign: ok');
