// Double-click in the graph editor: on an element or a connection's label it puts the cursor in the name or label field
// (no question about HTML content), a click on the label selects the connection, and on an empty spot it adds an element
// right there, also when zoomed out.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`graphDblClick: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Dbl.viz');
  fs.writeFileSync(file, '<flow id="d">\n  Eingang -> Versand: weiter\n</flow>\n');
  // Pinned, so the new element does not make the layout move them
  fs.mkdirSync(path.join(h.root, 'Dbl'));
  fs.writeFileSync(path.join(h.root, 'Dbl/layout.json'), JSON.stringify({ d: { Eingang: { x: 16, y: 16 }, Versand: { x: 216, y: 16 } } }));
  const page = await h.open('#/Darstellungen/Diagramme.md');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Dbl.viz', start: 0 } })));
  const node = (id: string) => page.locator(`.sd-node[data-id="${id}"]`);
  await node('Versand').waitFor();
  const focused = () => page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.value);

  // Zoom out, so positions have to be converted
  const canvas = (await page.locator('.ge .canvas').boundingBox())!;
  await page.mouse.move(canvas.x + 40, canvas.y + 40);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 250);
  await page.keyboard.up('Control');
  await page.waitForTimeout(300);

  await node('Eingang').dblclick();
  await page.waitForTimeout(300);
  assert.equal(await focused(), 'Eingang', 'double-click on an element focuses its name');

  const label = page.locator('.sd-edge-label');
  await label.click();
  await page.locator('.sd-edge.sd-selected[data-from="Eingang"]').waitFor({ state: 'attached', timeout: 3000 });
  await label.dblclick();
  await page.waitForTimeout(300);
  assert.equal(await focused(), 'weiter', 'double-click on a label focuses the label field');

  // Empty spot at the bottom right (far enough in that the new element does not stick out at the top or left)
  const wrap = (await page.locator('.ge .sd-graph').boundingBox())!;
  const x = wrap.x + wrap.width - 10, y = wrap.y + wrap.height - 4;
  await page.mouse.move(x, y);
  assert.ok(await page.evaluate(([x, y]) => document.querySelector('.ge .canvas > div')!.shadowRoot!.elementFromPoint(x, y)?.matches('.sd-graph, .sd-graph-edges'), [x, y]), 'the spot is free');
  const scale = (await node('Eingang').boundingBox())!.width / (await node('Eingang').evaluate((el) => (el as HTMLElement).offsetWidth));
  await page.mouse.dblclick(x, y);
  await page.waitForTimeout(1500);
  const added = page.locator('.sd-node.sd-selected');
  const b = (await added.boundingBox())!;
  assert.ok(Math.abs(b.x - (x - 70 * scale)) < 6 && Math.abs(b.y - (y - 25 * scale)) < 6, `new element under the pointer (${b.x},${b.y} for ${x},${y} at ${scale})`);
  await page.keyboard.type('Archiv');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  assert.match(fs.readFileSync(file, 'utf8'), /^\s*Archiv$/m, 'typing names the new element');
  await page.context().close();
} finally {
  await h.close();
}
console.log('graphDblClick: ok');
