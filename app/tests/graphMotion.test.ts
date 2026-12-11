// A new layout in the graph editor does not jump: boxes slide from their old place (transform), the lines appear
// once they are there. With reduced motion the new layout is shown at once.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shownNode, skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`graphMotion: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Motion.viz');
  fs.writeFileSync(file, '<flow id="m">\n  A -> B\n  A -> C\n  B -> D\n  C -> E\n  D -> F\n  E -> F\n</flow>\n');
  const page = await h.open('#/Darstellungen/Diagramme.md');
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Motion.viz', start: 0 } })));
  const node = (id: string) => page.locator(shownNode(id));
  await node('F').waitFor();
  // Record the animations the drawing starts
  await page.evaluate(() => {
    const w = window as unknown as { anims: string[] };
    w.anims = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, frames, o) {
      w.anims.push(`${this.getAttribute('class')?.split(' ')[0]}:${Object.keys(frames as object).filter((k) => k !== 'offset').join()}`);
      return animate.call(this, frames, o);
    };
  });
  const anims = () => page.evaluate(() => (window as unknown as { anims: string[] }).anims.splice(0));
  const lefts = () => page.locator('.ge .sd-graph .sd-node').evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.id}@${(e as HTMLElement).style.left},${(e as HTMLElement).style.top}`).join(' '));
  const connect = async (from: string, to: string) => {
    // Point at it (a click would redraw the diagram under the pointer); the handles show on hover
    await node(from).hover();
    const a = (await node(from).locator('.sd-connect-right').boundingBox())!;
    const b = (await node(to).boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1500);
  };

  // A loop back moves boxes: they slide, the lines are hidden meanwhile
  let was = await lefts();
  await anims();
  await connect('F', 'B');
  assert.match(fs.readFileSync(file, 'utf8'), /F -> B\n/);
  assert.notEqual(await lefts(), was, 'the layout changed');
  const seen = await anims();
  assert.ok(seen.includes('sd-node:transform'), `boxes slide: ${seen}`);
  assert.ok(seen.includes('sd-graph-edges:opacity'), `lines fade in: ${seen}`);

  // Selecting redraws without moving anything: nothing slides
  await node('A').click();
  await page.waitForTimeout(500);
  assert.deepEqual(await anims(), []);

  // Reduced motion: the new layout at once
  await page.emulateMedia({ reducedMotion: 'reduce' });
  was = await lefts();
  await connect('E', 'C');
  assert.notEqual(await lefts(), was, 'the layout changed');
  assert.deepEqual(await anims(), []);
  await page.context().close();
} finally {
  await h.close();
}
console.log('graphMotion: ok');
