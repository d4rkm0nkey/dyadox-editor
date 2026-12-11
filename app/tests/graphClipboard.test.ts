// Graph editor: Ctrl+C / Ctrl+V / Ctrl+D copy the selection as shorthand (elements and the connections between them),
// copies get a key of their own and stand offset next to the original; the empty canvas below a short diagram starts
// the selection rectangle (no text selection) and a double-click there adds an element; pinned elements carry a mark.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shownNode, skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`graphClipboard: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Clip.viz');
  fs.writeFileSync(file, '<flow id="c">\n  Eingang -> Versand: weiter\n  Versand -> Ende\n</flow>\n');
  fs.mkdirSync(path.join(h.root, 'Clip'));
  fs.writeFileSync(path.join(h.root, 'Clip/layout.json'), JSON.stringify({ c: { Eingang: { x: 16, y: 16 }, Versand: { x: 216, y: 16 } } }));
  const page = await h.open('#/Darstellungen/Diagramme.md');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Clip.viz', start: 0 } })));
  const node = (id: string) => page.locator(shownNode(id));
  await node('Ende').waitFor();
  const layout = () => JSON.parse(fs.readFileSync(path.join(h.root, 'Clip/layout.json'), 'utf8')).c;

  // Pinned elements carry a mark, the others not
  const mark = (id: string) => node(id).evaluate((el) => getComputedStyle(el, '::after').maskImage);
  assert.match(await mark('Eingang'), /url/, 'pinned element is marked');
  assert.equal(await mark('Ende'), 'none', 'free element is not marked');

  // Selection rectangle from the empty canvas below the diagram, around Eingang and Versand
  const canvas = (await page.locator('.ge .canvas').boundingBox())!;
  const wrap = (await page.locator('.ge .sd-graph').boundingBox())!;
  const e = (await node('Eingang').boundingBox())!, v = (await node('Versand').boundingBox())!;
  const below = Math.min(canvas.y + canvas.height - 10, wrap.y + wrap.height + 60);
  assert.ok(below > wrap.y + wrap.height + 10, 'there is empty canvas below the diagram');
  await page.mouse.move(v.x + v.width + 8, below);
  await page.mouse.down();
  await page.mouse.move(e.x - 4, e.y + 4, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.deepEqual(await page.locator('.ge .sd-node.sd-selected').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.id).sort()), ['Eingang', 'Versand']);
  assert.equal(await page.evaluate(() => String(getSelection())), '', 'no text of the page got selected');

  // Copy: shorthand of the two with the connection between them, not the one to Ende
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Eingang\nVersand\nEingang -> Versand: weiter');

  // Paste: copies with keys of their own, connected, offset next to the originals and selected
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(1200);
  assert.match(fs.readFileSync(file, 'utf8'), /eingang = Eingang\n\s*versand = Versand\n\s*\$eingang -> \$versand: weiter/);
  const pos = layout();
  assert.deepEqual([pos.$eingang, pos.$versand], [{ x: 40, y: 40 }, { x: 240, y: 40 }]);
  assert.deepEqual(await page.locator('.ge .sd-node.sd-selected').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.id).sort()), ['$eingang', '$versand']);

  // Duplicate: one more copy of the selection
  await page.keyboard.press('Control+d');
  await page.waitForTimeout(1200);
  assert.match(fs.readFileSync(file, 'utf8'), /\$eingang2 -> \$versand2: weiter/);
  assert.deepEqual(layout().$eingang2, { x: 64, y: 64 });

  // Plain text from elsewhere becomes an element
  await page.evaluate(() => navigator.clipboard.writeText('Archiv'));
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(1200);
  assert.match(fs.readFileSync(file, 'utf8'), /^\s*Archiv$/m);

  // Double-click on the empty canvas below the diagram adds an element there
  const before = (fs.readFileSync(file, 'utf8').match(/\n/g) ?? []).length;
  const w2 = (await page.locator('.ge .sd-graph').boundingBox())!;
  const y2 = Math.min(canvas.y + canvas.height - 10, w2.y + w2.height + 60);
  await page.mouse.dblclick(w2.x + 120, y2);
  await page.waitForTimeout(1200);
  assert.equal((fs.readFileSync(file, 'utf8').match(/\n/g) ?? []).length, before + 1, 'double-click below the diagram adds an element');
  await page.context().close();
} finally {
  await h.close();
}
console.log('graphClipboard: ok');
