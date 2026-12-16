// Zoom and pan in the graph editor: Ctrl + wheel zooms, and dragging, the selection rectangle and connecting
// still hit what is under the pointer. "1" goes back to 100 %, "0" fits, the middle button and Space + drag pan, and the zoom
// of a diagram lasts across a reload of the tab. The overview map shows up only while the diagram is larger than the
// canvas, and a click on it moves the view.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shownNode, skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`graphZoom: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Zoom.viz');
  fs.writeFileSync(file, '<flow id="z">\n  Eingang [start] -> Prüfung\n  Prüfung -> Versand\n  Versand -> Fertig [ende]\n</flow>\n');
  const page = await h.open('#/Darstellungen/Diagramme.md');
  const openEditor = () => page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Zoom.viz', start: 0 } })));
  await openEditor();
  const node = (id: string) => page.locator(shownNode(id));
  const box = async (id: string) => (await node(id).boundingBox())!;
  const zoomLabel = page.locator('.ge .zoom');
  await node('Fertig').waitFor();
  const w1 = (await box('Eingang')).width;
  const minimap = page.locator('.ge .minimap');
  assert.equal(await minimap.count(), 0, 'no overview map for a diagram that fits');

  // Ctrl + wheel over the canvas zooms out
  const canvas = page.locator('.ge .canvas');
  const cb = (await canvas.boundingBox())!;
  await page.mouse.move(cb.x + 40, cb.y + 40);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 250);
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  const z = (await box('Eingang')).width / w1;
  assert.ok(z > 0.5 && z < 0.7, `zoomed out (${z})`);
  assert.match(await zoomLabel.innerText(), /^6\d %$/);

  // Dragging moves the element as far as the pointer, not as far as the unscaled pixels
  const f0 = await box('Fertig');
  await page.mouse.move(f0.x + f0.width / 2, f0.y + f0.height / 2);
  await page.mouse.down();
  await page.mouse.move(f0.x + f0.width / 2 + 80, f0.y + f0.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  const dx = (await box('Fertig')).x - f0.x;
  assert.ok(Math.abs(dx - 80) < 6, `element followed the pointer (${dx})`);

  // The selection rectangle from the top left corner to just below Eingang selects only Eingang
  const wrap = (await page.locator('.ge .sd-graph').boundingBox())!;
  const e = await box('Eingang');
  await page.mouse.move(wrap.x + 3, wrap.y + 3);
  await page.mouse.down();
  await page.mouse.move(e.x + e.width + 3, e.y + e.height + 3, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.deepEqual(await page.locator('.sd-node.sd-selected').evaluateAll((els) => els.map((x) => (x as HTMLElement).dataset.id)), ['Eingang']);

  // Connecting with the handle finds the element under the pointer
  await node('Eingang').click();
  const a = (await page.locator('.sd-selected > .sd-connect-right').boundingBox())!;
  const v = await box('Versand');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(v.x + v.width / 2, v.y + v.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  assert.match(fs.readFileSync(file, 'utf8'), /Eingang -> Versand\n/, 'connection to the element under the pointer');

  // Shortcuts: 1 = 100 %, 0 = fit (at most 100 %)
  await canvas.focus();
  await page.keyboard.press('1');
  assert.equal(await zoomLabel.innerText(), '100 %');
  await page.keyboard.press('0');
  assert.ok(Number((await zoomLabel.innerText()).split(' ')[0]) <= 100, 'fit does not enlarge');

  // Middle button pans a zoomed-in diagram
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -600);
  await page.keyboard.up('Control');
  const before = await canvas.evaluate((c) => [c.scrollLeft, c.scrollTop]);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(cb.x + cb.width / 2 + 50, cb.y + cb.height / 2 + 30, { steps: 3 });
  await page.mouse.up({ button: 'middle' });
  const after = await canvas.evaluate((c) => [c.scrollLeft, c.scrollTop]);
  assert.ok(Math.abs(before[0] - after[0] - 50) <= 1 && Math.abs(before[1] - after[1] - 30) <= 1, `panned by the drag (${after} from ${before})`);

  // So does the left button while Space is held, and no element is moved or selected
  await page.keyboard.down('Space');
  await page.mouse.down();
  await page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  const back = await canvas.evaluate((c) => [c.scrollLeft, c.scrollTop]);
  assert.ok(Math.abs(back[0] - after[0] - 50) <= 1 && Math.abs(back[1] - after[1] - 30) <= 1, `panned with Space (${back} from ${after})`);

  // Zoomed in, the overview map appears; a click at its bottom right scrolls to the end, one at its top left back
  const mb = (await minimap.boundingBox())!;
  const scroll = () => canvas.evaluate((c) => [c.scrollLeft, c.scrollTop, c.scrollWidth - c.clientWidth, c.scrollHeight - c.clientHeight]);
  // A few pixels inside: the map has rounded corners, its very corner pixel belongs to the canvas below
  await page.mouse.click(mb.x + mb.width - 4, mb.y + mb.height - 4);
  const end = await scroll();
  const [, , maxL, maxT] = end;
  let [sl, st] = end;
  assert.ok(sl >= maxL - 1 && st >= maxT - 1, `map click scrolled to the end (${sl},${st} of ${maxL},${maxT})`);
  await page.mouse.click(mb.x + 4, mb.y + 4);
  [sl, st] = await scroll();
  assert.ok(sl <= 1 && st <= 1, `map click scrolled back (${sl},${st})`);
  assert.equal(await minimap.locator('.box').count(), 4, 'one box per element');

  // The zoom lasts across a reload
  const zoomed = await zoomLabel.innerText();
  await page.reload();
  // the app may restore the editor itself
  await page.waitForTimeout(1500);
  if (!(await node('Fertig').count())) await openEditor();
  await node('Fertig').waitFor();
  assert.equal(await zoomLabel.innerText(), zoomed);
  await page.context().close();
} finally {
  await h.close();
}
console.log('graphZoom: ok');
