// Timeline and board editor on a phone: the canvas takes the whole width, the side panel or the palette comes up from
// below, and a finger drags what the mouse drags (bars and their ends, the bar and the corner of a tile) while a finger
// on an empty area scrolls. The graph editor has its own test (graphTouch.test.ts).
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import { skipReason, startHarness } from './a11y/harness';
import { fingers, line, phone } from './a11y/touch';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`editorTouch: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
const open = async (page: Page, file: string) => {
  await page.goto(`${h.base}?ui=de#/Einstieg.md`);
  await page.locator('main .cm-content').first().waitFor();
  await page.evaluate((f) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: f, start: 0 } })), file);
};
const waitChange = async (file: string, before: string) => {
  for (let i = 0; i < 80 && fs.readFileSync(file, 'utf8') === before; i++) await new Promise((r) => setTimeout(r, 100));
  return fs.readFileSync(file, 'utf8');
};

try {
  // ------------------------------------------------------------------------------------------- timeline
  {
    const file = path.join(h.root, 'Plan.viz');
    fs.writeFileSync(file, '<timeline id="t" year="2026">\n  == Team ==\n  Alpha: Jan–Feb\n  == Ops ==\n  Beta: Jul–Aug\n</timeline>\n');
    const page = await phone(h.browser);
    const touch = await fingers(page);
    await open(page, 'Plan.viz');
    const bar = (name: string) => page.locator('.te .bar[data-i]', { hasText: name });
    await bar('Alpha').waitFor();
    await page.waitForTimeout(500);
    const panel = page.locator('.te .panel');
    const canvas = page.locator('.te .canvas');
    assert.ok((await canvas.boundingBox())!.width > 340, 'the canvas takes the width');
    assert.equal(await panel.isVisible(), false, 'no panel without a selection');
    assert.ok(await canvas.evaluate((c) => c.scrollWidth > c.clientWidth), 'the months keep a width and scroll');

    // Tap selects, the panel comes up from below
    let b = (await bar('Alpha').boundingBox())!;
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(300);
    assert.ok(await panel.isVisible(), 'panel shown');
    assert.ok((await panel.boundingBox())!.y > 300, 'as a sheet at the bottom');

    // A finger drags the bar two months to the right
    const monthW = (await page.locator('.te .lane[data-lane="0"] .track').boundingBox())!.width / 12;
    b = (await bar('Alpha').boundingBox())!;
    const before = fs.readFileSync(file, 'utf8');
    await touch([line({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, { x: b.x + b.width / 2 + 2 * monthW, y: b.y + b.height / 2 })]);
    const after = await waitChange(file, before);
    assert.match(after, /Alpha: (Mär|Mar)–Apr/, `dragged by touch: ${after}`);

    // ✕ closes the panel; one finger on an empty track scrolls instead of drawing a bar
    await page.locator('.te .sheet-close').tap();
    await page.waitForTimeout(300);
    assert.equal(await panel.isVisible(), false, '✕ closes the panel');
    const track = (await page.locator('.te .lane[data-lane="1"] .track').boundingBox())!;
    const x0 = await canvas.evaluate((c) => c.scrollLeft);
    const text = fs.readFileSync(file, 'utf8');
    await touch([line({ x: track.x + 40, y: track.y + 10 }, { x: track.x - 200, y: track.y + 10 })]);
    assert.ok(await canvas.evaluate((c) => c.scrollLeft) > x0 + 50, 'one finger scrolls the timeline');
    await page.waitForTimeout(500);
    assert.equal(fs.readFileSync(file, 'utf8'), text, 'scrolling adds no bar');
    await page.context().close();
  }

  // ------------------------------------------------------------------------------------------- board
  {
    const file = path.join(h.root, 'Darstellungen/Bausteine/lagebild.viz');
    const page = await phone(h.browser);
    const touch = await fingers(page);
    await open(page, 'Darstellungen/Bausteine/lagebild.viz');
    const item = (id: string) => page.locator(`.be .board-item[data-key="${id}"]`);
    await item('k1').waitFor();
    await page.waitForTimeout(500);
    const palette = page.locator('.be .palette');
    assert.ok((await page.locator('.be .canvas').boundingBox())!.width > 340, 'the canvas takes the width');
    assert.equal(await palette.isVisible(), false, 'the palette waits behind a button');

    // "Add" opens the palette from below; an entry adds a tile and closes it
    await page.locator('.be .toolbar .narrow-only').tap();
    assert.ok(await palette.isVisible(), 'palette shown');
    const before = fs.readFileSync(file, 'utf8');
    await palette.locator('.item').first().tap();
    await page.waitForTimeout(300);
    assert.equal(await palette.isVisible(), false, 'the palette closes after adding');
    assert.ok((await waitChange(file, before)).length > before.length, 'a tile was added');

    // Tap selects a tile; a finger on its corner makes it larger, on its bar moves it
    await item('k1').scrollIntoViewIfNeeded();
    let k = (await item('k1').boundingBox())!;
    await page.touchscreen.tap(k.x + k.width / 2, k.y + k.height / 2);
    await page.waitForTimeout(300);
    const rs = (await item('k1').locator('.bi-resize').boundingBox())!;
    assert.ok(rs.width >= 20, `corner ${rs.width}px`);
    await touch([line({ x: rs.x + rs.width / 2, y: rs.y + rs.height / 2 }, { x: rs.x + rs.width / 2 + 80, y: rs.y + rs.height / 2 + 40 })]);
    await page.waitForTimeout(400);
    const w1 = (await item('k1').boundingBox())!.width;
    assert.ok(Math.abs(w1 - k.width - 80) <= 8, `the corner widens the tile (${k.width} → ${w1})`);
    k = (await item('k1').boundingBox())!;
    const grip = (await item('k1').locator('.bi-bar .bi-name').boundingBox())!;
    await touch([line({ x: grip.x + 10, y: grip.y + grip.height / 2 }, { x: grip.x + 10 + 64, y: grip.y + grip.height / 2 + 48 })]);
    await page.waitForTimeout(400);
    const k2 = (await item('k1').boundingBox())!;
    assert.ok(Math.abs(k2.x - k.x - 64) <= 8 && Math.abs(k2.y - k.y - 48) <= 8, `the bar moves the tile (${k.x},${k.y} → ${k2.x},${k2.y})`);
    await page.context().close();
  }
  console.log('editorTouch ok');
} finally {
  await h.close();
}
