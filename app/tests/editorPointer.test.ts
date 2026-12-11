// Pointer and arrow-key behaviour of the three diagram editors, as a safety net for shared helpers:
// timeline: dragging a bar shifts it by whole months and into another lane, N adds entries with unique names;
// board: the resize corner makes a tile larger, a frame on an empty area selects, Shift+arrow extends the selection;
// graph: an arrow selects the neighbour, Shift+arrow extends, N adds elements with unique names.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { shownNode, skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`editorPointer: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));

const waitFor = async (file: string, re: RegExp, msg: string) => {
  for (let i = 0; i < 40 && !re.test(fs.readFileSync(file, 'utf8')); i++) await new Promise((r) => setTimeout(r, 100));
  assert.match(fs.readFileSync(file, 'utf8'), re, msg);
};
/** The lines that `after` has and `before` has not. */
const added = (before: string, after: string) => {
  const old = new Set(before.split('\n'));
  return after.split('\n').filter((l) => !old.has(l)).map((l) => l.trim());
};
const waitChange = async (file: string, before: string) => {
  for (let i = 0; i < 80 && fs.readFileSync(file, 'utf8') === before; i++) await new Promise((r) => setTimeout(r, 100));
  return fs.readFileSync(file, 'utf8');
};
const open = (page: Page, file: string) =>
  page.evaluate((f) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: f, start: 0 } })), file);

try {
  // ------------------------------------------------------------------------------------------- timeline
  {
    const file = path.join(h.root, 'Plan.viz');
    fs.writeFileSync(file, '<timeline id="t" year="2026">\n  == Team ==\n  Alpha: Jan–Feb\n  == Ops ==\n  Beta: Jul–Aug\n</timeline>\n');
    const page = await h.open('#/Darstellungen/Zeitachse.md');
    await open(page, 'Plan.viz');
    const track = (lane: number) => page.locator(`.te .lane[data-lane="${lane}"] .track`);
    const bar = (name: string) => page.locator('.te .bar[data-i]', { hasText: name });
    await bar('Alpha').waitFor();
    const monthW = async () => (await track(0).boundingBox())!.width / 12;

    // Drag Alpha two months to the right: Mar–Apr
    let b = (await bar('Alpha').boundingBox())!;
    let x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 2 * (await monthW()), y, { steps: 8 });
    await page.mouse.up();
    await waitFor(file, /== Team ==\n {2}Alpha: M[aä]r–Apr\n/, 'dragging a bar shifts it by whole months');

    // Drag Alpha down into the lane Ops
    await page.waitForTimeout(1000);
    b = (await bar('Alpha').boundingBox())!;
    x = b.x + b.width / 2; y = b.y + b.height / 2;
    const ops = (await track(1).boundingBox())!;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, ops.y + ops.height / 2, { steps: 8 });
    await page.mouse.up();
    await waitFor(file, /== Ops ==\n(?: {2}[^\n]*\n)* {2}Alpha: M[aä]r–Apr\n/, 'dragging a bar into another lane moves it there');
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /== Team ==\n {2}Alpha/, 'the bar left its old lane');
    assert.equal(await page.locator('.te .tl.dragging, .te .drag-info').count(), 0, 'no drag state is left after release');

    // N twice: the second entry gets the name of the first with " 2"
    await page.waitForTimeout(1000);
    await page.locator('.te .canvas').focus();
    let before = fs.readFileSync(file, 'utf8');
    await page.keyboard.press('n');
    let after = await waitChange(file, before);
    const first = added(before, after).map((l) => l.split(':')[0].replace(/\s*\[.*$/, '')).find(Boolean);
    assert.ok(first, 'N adds an entry');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1000);
    before = after;
    await page.keyboard.press('n');
    after = await waitChange(file, before);
    assert.ok(added(before, after).some((l) => l.startsWith(`${first} 2`)), `the second new entry is "${first} 2" (${added(before, after)})`);
    await page.context().close();
  }

  // ------------------------------------------------------------------------------------------- board
  {
    const page = await h.open('#/Darstellungen/Bausteine.md');
    await open(page, 'Darstellungen/Bausteine/lagebild.viz');
    const item = (id: string) => page.locator(`.be .board-item[data-key="${id}"]`);
    const selected = () => page.locator('.be .board-item.sel').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key).sort());
    await item('k3').waitFor();

    // Resize corner: the tile gets larger by about the dragged distance (8 px grid)
    await item('k1').hover();
    const w0 = (await item('k1').boundingBox())!.width;
    const rs = (await item('k1').locator('.bi-resize').boundingBox())!;
    await page.mouse.move(rs.x + rs.width / 2, rs.y + rs.height / 2);
    await page.mouse.down();
    await page.mouse.move(rs.x + rs.width / 2 + 80, rs.y + rs.height / 2 + 40, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(600);
    const w1 = (await item('k1').boundingBox())!.width;
    assert.ok(Math.abs(w1 - w0 - 80) <= 8, `the resize corner widens the tile by the drag (${w0} → ${w1})`);
    assert.equal(await page.locator('.be .board-item.dragging').count(), 0, 'no drag state is left after resizing');

    // A frame drawn from an empty area of the board selects the tiles it touches
    const k1 = (await item('k1').boundingBox())!;
    const empty = await page.locator('.be .board').evaluate((board) => {
      const root = board.getRootNode() as ShadowRoot | Document;
      const r = board.getBoundingClientRect();
      for (let y = r.bottom - 4; y > r.top; y -= 8) for (let x = r.right - 4; x > r.left; x -= 8) if (root.elementFromPoint(x, y) === board) return { x, y };
      return null;
    });
    assert.ok(empty, 'the board has an empty spot');
    await page.mouse.move(empty.x, empty.y);
    await page.mouse.down();
    await page.mouse.move(k1.x + k1.width / 2, k1.y + k1.height / 2, { steps: 8 });
    await page.mouse.up();
    assert.ok((await selected()).includes('k1'), `the frame selects k1 (${await selected()})`);
    assert.equal(await page.locator('.be .board .rubber').count(), 0, 'the frame goes away on release');

    // A click on an empty spot clears the selection
    await page.mouse.click(empty.x, empty.y);
    assert.deepEqual(await selected(), [], 'a click on an empty spot clears the selection');

    // Arrow keys: from k1, Shift+arrow adds the neighbour, a plain arrow selects only the next one
    await item('k1').hover();
    const kb = (await item('k1').locator('.bi-bar').boundingBox())!;
    await page.mouse.click(kb.x + 20, kb.y + kb.height / 2);
    assert.deepEqual(await selected(), ['k1'], 'a click on the bar selects the tile');
    await page.locator('.be .canvas').focus();
    await page.keyboard.press('Shift+ArrowRight');
    const two = await selected();
    assert.equal(two.length, 2, `Shift+ArrowRight extends the selection (${two})`);
    assert.ok(two.includes('k1'), 'the first tile stays selected');
    await page.keyboard.press('ArrowRight');
    const one = await selected();
    assert.equal(one.length, 1, `ArrowRight selects one tile (${one})`);
    assert.notEqual(one[0], 'k1', 'and moves away from k1');
    await page.context().close();
  }

  // ------------------------------------------------------------------------------------------- graph
  {
    const file = path.join(h.root, 'Nav.viz');
    fs.writeFileSync(file, '<flow id="n">\n  A -> B\n</flow>\n');
    const page = await h.open('#/Darstellungen/Diagramme.md');
    await open(page, 'Nav.viz');
    const node = (id: string) => page.locator(shownNode(id));
    const selected = () => page.locator('.ge .sd-graph:not([style*="visibility: hidden"]) .sd-node.sd-selected').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id).sort());
    await node('B').waitFor();
    const a = (await node('A').boundingBox())!, bb = (await node('B').boundingBox())!;
    const dx = bb.x - a.x, dy = bb.y - a.y;
    const toB = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'ArrowRight' : 'ArrowLeft') : (dy > 0 ? 'ArrowDown' : 'ArrowUp');

    await node('A').click();
    await page.waitForTimeout(300);
    assert.deepEqual(await selected(), ['A'], 'a click selects A');
    // the source pane keeps the focus it got on opening; the arrow commands act on the canvas
    await page.locator('.ge .canvas').focus();
    await page.keyboard.press(`Shift+${toB}`);
    await page.waitForTimeout(300);
    assert.deepEqual(await selected(), ['A', 'B'], `Shift+${toB} adds B`);
    await page.keyboard.press('Escape');
    await node('A').click();
    await page.waitForTimeout(300);
    await page.locator('.ge .canvas').focus();
    await page.keyboard.press(toB);
    await page.waitForTimeout(300);
    assert.deepEqual(await selected(), ['B'], `${toB} selects B`);

    // N twice without selection: the second element gets the name of the first with " 2"
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.locator('.ge .canvas').focus();
    let before = fs.readFileSync(file, 'utf8');
    await page.keyboard.press('n');
    let after = await waitChange(file, before);
    const first = added(before, after).find(Boolean);
    assert.ok(first, 'N adds an element');
    const name = first.split('->').pop()!.trim();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await page.locator('.ge .canvas').focus();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1000);
    before = after;
    await page.keyboard.press('n');
    after = await waitChange(file, before);
    assert.ok(after.includes(`${name} 2`), `the second new element is "${name} 2" (${added(before, after)})`);
    await page.context().close();
  }
  console.log('editorPointer ok');
} finally {
  await h.close();
}
