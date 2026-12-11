// Dragging a step of a swimlane diagram into another lane moves its line into that lane's block.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shownNode, skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`pluginDrag: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Lanes.viz');
  fs.writeFileSync(file, '<swimlane>\n  Kunde:\n    Bestellen\n  Service:\n    Prüfen\n  Bestellen -> Prüfen\n</swimlane>\n');
  const page = await h.open('#/Darstellungen/Diagramme.md');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Lanes.viz', start: 0 } })));
  const node = page.locator(shownNode('Prüfen'));
  await node.waitFor();
  await page.waitForTimeout(500);
  const n = (await node.boundingBox())!;
  const lane = (await page.locator('.sd-graph:not([style*="visibility: hidden"]) .sd-group[data-id="Kunde"]').boundingBox())!;
  await page.mouse.move(n.x + n.width / 2, n.y + n.height / 2);
  await page.mouse.down();
  await page.mouse.move(n.x + n.width / 2, lane.y + lane.height / 2, { steps: 10 });
  await page.mouse.up();
  for (let i = 0; i < 40 && !/Kunde:\n(?: {4}[^\n]*\n)* {4}Prüfen\n/.test(fs.readFileSync(file, 'utf8')); i++) await page.waitForTimeout(100);
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /Kunde:\n(?: {4}[^\n]*\n)* {4}Prüfen\n/, 'the step is in the lane "Kunde"');
  assert.doesNotMatch(text, /Service:\n {4}Prüfen/, 'and no longer in "Service"');
  assert.equal(await page.locator('.ge .sd-dragging').count(), 0, 'no drag state is left');
  console.log('pluginDrag ok');
} finally {
  await h.close();
}
