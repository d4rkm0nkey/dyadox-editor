// Connecting two elements with the mouse puts the cursor in the label of the new connection, so typing does not
// trigger single-key shortcuts. Enter saves the label, Escape leaves the connection without one. The end of a selected
// connection can be dragged onto another element; a handle dropped on an empty spot adds a connected element.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from 'playwright-core';
import { shownNode, skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`graphConnect: skipped (${skip})`);
  process.exit(0);
}

/** Drags from the center of `from` (a locator's box) to the center of the box of `to` or to a point. */
async function drag(page: Page, from: Locator, to: Locator | { x: number; y: number }) {
  const a = (await from.boundingBox())!;
  const b = 'x' in to ? to : await to.boundingBox().then((r) => ({ x: r!.x + r!.width / 2, y: r!.y + r!.height / 2 }));
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
}

/** Connects two elements: points at `from` (no click) and drags the handle at its right edge onto `to`. */
async function connect(page: Page, from: string, to: string) {
  const node = (id: string) => page.locator(shownNode(id));
  await node(from).hover();
  await drag(page, node(from).locator('.sd-connect-right'), node(to));
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Darstellungen/Diagramme.md');
  const start = fs.readFileSync(file, 'utf8').indexOf('<flow>');
  const page = await h.open('#/Darstellungen/Diagramme.md');
  await page.evaluate((start) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Darstellungen/Diagramme.md', start } })), start);
  await page.locator(shownNode('Fertig')).waitFor();

  await connect(page, 'Eingang', 'Fertig');
  await page.keyboard.type('Retoure');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /Eingang -> Fertig: Retoure\n/, 'Enter saves the typed label');
  assert.doesNotMatch(text, /^\s*oure/m, 'no shortcut turned the text into a new element');

  await connect(page, 'Versand', 'Eingang');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  assert.match(fs.readFileSync(file, 'utf8'), /Versand -> Eingang\n/, 'Escape keeps the connection without a label');

  // The selected connection has grips at its ends: dragging the end onto another element hangs it there
  await page.locator('.sd-edge-label', { hasText: 'Retoure' }).click();
  await page.locator('.sd-edge.sd-selected[data-from="Eingang"][data-to="Fertig"]').waitFor({ state: 'attached', timeout: 3000 });
  const grip = page.locator('.sd-edge-grip[data-end="to"]');
  await grip.waitFor({ timeout: 3000 });
  await page.waitForTimeout(500); // the selection redraws the diagram
  await drag(page, grip, page.locator(shownNode('Versand')));
  await page.waitForTimeout(1500);
  assert.match(fs.readFileSync(file, 'utf8'), /Eingang -> Versand: Retoure\n/, 'the end of the connection moved to Versand');

  // Lines run below the groups (here: swimlanes); a real click on a line inside one still selects the connection
  const lanes = fs.readFileSync(file, 'utf8').indexOf('<swimlane>');
  await page.evaluate((start) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Darstellungen/Diagramme.md', start } })), lanes);
  const edge = page.locator('.sd-graph-edit .sd-edge[data-from="Urlaub beantragt"][data-to="Vertretung geklärt"]');
  await edge.waitFor();
  const lane = page.locator('.sd-graph-edit .sd-group[data-id="Mitarbeiterin"]');
  const box = (await lane.boundingBox())!;
  const spot = await edge.locator('.sd-edge-line').evaluate((p: SVGPathElement, b) => {
    for (let i = 1; i < 100; i++) {
      const q = p.getPointAtLength(p.getTotalLength() * i / 100).matrixTransform(p.getScreenCTM()!);
      const top = (p.getRootNode() as ShadowRoot).elementFromPoint(q.x, q.y);
      if (q.y > b.y + 2 && q.y < b.y + b.height - 2 && top?.closest('.sd-edge') === p.parentNode) return { x: q.x, y: q.y };
    }
    return null;
  }, box);
  assert.ok(spot, 'a point of the line inside the lane is not covered by the lane');
  await page.mouse.click(spot.x, spot.y);
  await page.locator('.sd-edge.sd-selected[data-from="Urlaub beantragt"]').waitFor({ timeout: 3000 });
  // The free area of a group is free area of the diagram: a click clears the selection; the group is selected via its title
  const title = (await lane.locator('.sd-group-label').boundingBox())!;
  await page.mouse.click(title.x + title.width + 8, box.y + box.height - 6);
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.sd-graph-edit .sd-selected').count(), 0, 'a click on the free area of a lane selects nothing');
  await lane.locator('.sd-group-label').click();
  await page.locator('.sd-group.sd-selected[data-id="Mitarbeiterin"]').waitFor({ timeout: 3000 });

  // Handles show on hover without a selection; dropped on an empty spot, the handle adds a connected element there
  fs.writeFileSync(path.join(h.root, 'Conn.viz'), '<flow id="c">\n  A -> B\n</flow>\n');
  fs.mkdirSync(path.join(h.root, 'Conn'));
  fs.writeFileSync(path.join(h.root, 'Conn/layout.json'), JSON.stringify({ c: { A: { x: 16, y: 16 }, B: { x: 216, y: 16 } } }));
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Conn.viz', start: 0 } })));
  const a = page.locator(shownNode('A'));
  await a.waitFor();
  // Opening puts the cursor in the source and selects A (first line): to the canvas and Esc clears it
  await page.keyboard.press('Control+j');
  await page.keyboard.press('Escape');
  await page.locator('.ge .sd-node.sd-selected').waitFor({ state: 'detached', timeout: 3000 });
  const bottom = a.locator('.sd-connect-bottom');
  assert.equal(await bottom.isVisible(), false, 'no handle before pointing at the element');
  await a.hover();
  assert.equal(await bottom.isVisible(), true, 'handle on hover');
  const ab = (await a.boundingBox())!;
  await drag(page, bottom, { x: ab.x + ab.width / 2, y: ab.y + ab.height + 150 });
  await page.waitForTimeout(800);
  await page.keyboard.type('Archiv');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  assert.match(fs.readFileSync(path.join(h.root, 'Conn.viz'), 'utf8'), /^\s*A -> Archiv$/m, 'new element connected to A');
  await page.context().close();
} finally {
  await h.close();
}
console.log('graphConnect: ok');
