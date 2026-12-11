// Positions of a diagram written directly in a page: dragging saves them in the page's folder (Seite/layout.json)
// without asking to move the diagram into a file of its own. Renaming the page takes them along; unpinning the
// last position removes the file and the folder that only held it.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shownNode, skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`pageLayout: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const text = '# Pos\n\n<flow>\n  A -> B\n</flow>\n';
  fs.writeFileSync(path.join(h.root, 'Pos.md'), text);
  const page = await h.open('#/Pos.md');
  const openEditor = (file: string) => page.evaluate(([file, start]) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file, start } })), [file, text.indexOf('<flow')] as const);
  await openEditor('Pos.md');
  const node = (id: string) => page.locator(shownNode(id));
  await node('B').waitFor();

  // Drag A to the right: saved at once, no dialog
  const b = (await node('A').boundingBox())!;
  const gx = b.x + b.width * 0.3, gy = b.y + b.height * 0.3;
  await page.mouse.move(gx, gy);
  await page.mouse.down();
  await page.mouse.move(gx + 60, gy + 40, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(1200);
  assert.equal(await page.getByRole('dialog').count(), 0, 'no question to move the diagram out');
  assert.match(fs.readFileSync(path.join(h.root, 'Pos.md'), 'utf8'), /<flow id="flow-1">\n {2}A -> B\n<\/flow>/, 'the diagram stays in the page and gets an id');
  const layout = JSON.parse(fs.readFileSync(path.join(h.root, 'Pos/layout.json'), 'utf8'));
  assert.deepEqual(Object.keys(layout['flow-1']), ['A'], 'the position of A is in Pos/layout.json');

  // Renaming the page takes the folder with its layout.json along
  await page.keyboard.press('Escape');
  await page.locator('.tree [role="treeitem"][data-key="Pos.md"]').click();
  await page.keyboard.press('F2');
  const input = page.getByRole('dialog').locator('input').first();
  await input.fill('Pos2');
  await input.press('Enter');
  await page.waitForTimeout(1200);
  assert.ok(fs.existsSync(path.join(h.root, 'Pos2/layout.json')) && !fs.existsSync(path.join(h.root, 'Pos')), 'positions moved with the page');

  // Unpinning everything removes the file and the folder
  await openEditor('Pos2.md');
  await node('B').waitFor();
  await page.getByRole('button', { name: /Positionen verwerfen/ }).click();
  await page.waitForTimeout(1500);
  assert.ok(!fs.existsSync(path.join(h.root, 'Pos2')), 'no empty layout.json or folder left behind');
  await page.context().close();
} finally {
  await h.close();
}
console.log('pageLayout: ok');
