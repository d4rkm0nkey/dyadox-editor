// Connecting two elements with the mouse puts the cursor in the label of the new connection, so typing does not
// trigger single-key shortcuts. Enter saves the label, Escape leaves the connection without one.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`graphConnect: skipped (${skip})`);
  process.exit(0);
}

async function drag(page: Page, from: string, to: string) {
  const node = (id: string) => page.locator(`.sd-node[data-id="${id}"]`);
  await node(from).click();
  const a = (await page.locator('.sd-connect').boundingBox())!;
  const b = (await node(to).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Darstellungen/Diagramme.md');
  const start = fs.readFileSync(file, 'utf8').indexOf('<flow>');
  const page = await h.open('#/Darstellungen/Diagramme.md');
  await page.evaluate((start) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Darstellungen/Diagramme.md', start } })), start);
  await page.locator('.sd-node[data-id="Fertig"]').waitFor();

  await drag(page, 'Eingang', 'Fertig');
  await page.keyboard.type('Retoure');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /Eingang -> Fertig: Retoure\n/, 'Enter saves the typed label');
  assert.doesNotMatch(text, /^\s*oure/m, 'no shortcut turned the text into a new element');

  await drag(page, 'Versand', 'Eingang');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  assert.match(fs.readFileSync(file, 'utf8'), /Versand -> Eingang\n/, 'Escape keeps the connection without a label');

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
  await page.context().close();
} finally {
  await h.close();
}
console.log('graphConnect: ok');
