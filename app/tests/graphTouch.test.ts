// The graph editor on a phone: the canvas takes the whole width, the properties come up from below while something is
// selected, and the fingers do what the mouse does (tap selects, drag moves, a handle connects, two fingers zoom, one
// finger on an empty area scrolls, a double tap adds an element). On touch the source starts closed and takes no focus.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`graphTouch: skipped (${skip})`);
  process.exit(0);
}

type Point = { x: number; y: number };
const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
fs.writeFileSync(path.join(h.root, 'Mobil.md'), '# Mobil\n\n<c4-context>\n  Kundin [person] -> Shop: bestellt\n  Shop -> Lager: holt\n  Lager [extern]\n</c4-context>\n');
try {
  const ctx = await h.browser.newContext({ locale: 'de', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`graphTouch: page error: ${e.message}`));
  await page.goto(`${h.base}?ui=de#/Mobil.md`);
  await page.locator('.cm-lp-block').first().waitFor();
  await page.waitForTimeout(1000);
  await page.locator('.cm-lp-block').first().locator('[data-act="edit"]').evaluate((b) => (b as HTMLElement).click());
  await page.locator('.ge .sd-node[data-id="Shop"]').waitFor();
  await page.waitForTimeout(800);

  const cdp = await ctx.newCDPSession(page);
  /** One list of points per finger, played at the same time */
  const touch = async (fingers: Point[][]) => {
    const at = (i: number) => fingers.map((f, id) => ({ ...f[Math.min(i, f.length - 1)], id }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (let i = 1; i < Math.max(...fingers.map((f) => f.length)); i++) {
      await page.waitForTimeout(16);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
  };
  const line = (a: Point, b: Point, n = 12) => Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }));
  const center = async (id: string) => {
    const b = (await page.locator(`.ge .sd-node[data-id="${id}"]`).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const selected = () => page.locator('.ge .sd-node.sd-selected').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));
  const source = () => page.locator('.ge .src .cm-content').evaluate((e) => (e as HTMLElement).innerText);
  const panel = page.locator('.ge .panel');
  const canvas = page.locator('.ge .canvas');

  // Layout: the canvas fills the width, no properties and no focus in a text field while nothing is selected
  const cb = (await canvas.boundingBox())!;
  assert.ok(cb.width > 340, `canvas width ${cb.width}`);
  assert.equal(await panel.isVisible(), false, 'no properties without a selection');
  assert.equal(await page.locator('.ge .src.open').count(), 0, 'the source starts closed');
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest('.cm-editor, input, textarea')), false, 'no screen keyboard on opening');

  // Tap selects, the properties come up from below; ✕ closes them
  const shop = await center('Shop');
  await page.touchscreen.tap(shop.x, shop.y);
  await page.waitForTimeout(300);
  assert.deepEqual(await selected(), ['Shop']);
  assert.ok(await panel.isVisible(), 'properties shown');
  const pb = (await panel.boundingBox())!;
  assert.ok(pb.x < 20 && pb.width > 340 && pb.y > cb.y + 200, 'the properties are a sheet at the bottom');

  // Drag moves the element
  await touch([line(shop, { x: shop.x + 60, y: shop.y + 40 })]);
  const moved = await center('Shop');
  assert.ok(Math.abs(moved.x - shop.x - 60) < 4 && Math.abs(moved.y - shop.y - 40) < 4, `moved to ${JSON.stringify(moved)}`);

  // A handle, large enough for a finger, dragged onto an empty spot adds a connected element
  const handle = (await page.locator('.ge .sd-node[data-id="Shop"] .sd-connect-bottom').boundingBox())!;
  assert.ok(handle.width >= 20, `handle ${handle.width}px`);
  await touch([line({ x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, { x: handle.x, y: handle.y + 140 })]);
  await page.waitForTimeout(400);
  await page.locator('.ge .src .head').tap();
  assert.match(await source(), /Shop -> Ne(w|ues) [Ee]lement/, 'connected element added');
  await page.locator('.ge .src .head').tap();
  await page.locator('.ge .sheet-close').tap();
  await page.waitForTimeout(300);
  assert.deepEqual(await selected(), []);
  assert.equal(await panel.isVisible(), false, '✕ closes the properties');

  // Two fingers zoom
  const mid = { x: cb.x + cb.width / 2, y: cb.y + 120 };
  await touch([line({ x: mid.x - 30, y: mid.y }, { x: mid.x - 90, y: mid.y }), line({ x: mid.x + 30, y: mid.y }, { x: mid.x + 90, y: mid.y })]);
  assert.equal(await page.locator('.ge .zoom').innerText(), '300 %', 'pinch zooms');

  // One finger on an empty area scrolls
  const free = await page.evaluate(([x0, y0, w, hh]) => {
    for (let y = y0 + hh - 40; y > y0 + 40; y -= 20) for (let x = x0 + w - 40; x > x0 + 40; x -= 20) {
      let e: Element | null = document.elementFromPoint(x, y);
      while (e?.shadowRoot) { const i = e.shadowRoot.elementFromPoint(x, y); if (!i || i === e) break; e = i; }
      let blocked = false;
      for (let c: Node | null = e; c && c !== document.body; c = (c as Element).parentElement ?? ((c.getRootNode() as ShadowRoot).host ?? null)) {
        if (c instanceof Element && (getComputedStyle(c).touchAction === 'none' || c.matches('.toolbar, .src, .panel'))) blocked = true;
      }
      if (e && !blocked) return { x, y };
    }
    return null;
  }, [cb.x, cb.y, cb.width, cb.height]);
  assert.ok(free, 'an empty spot on the canvas');
  const scroll = () => canvas.evaluate((c) => c.scrollTop);
  const top = await scroll();
  await touch([line(free!, { x: free!.x, y: free!.y - 150 })]);
  assert.ok(await scroll() > top + 50, 'one finger scrolls');
  assert.deepEqual(await selected(), [], 'scrolling selects nothing');

  // Double tap on an empty spot adds an element there
  await page.locator('.ge .zoom').tap();
  await page.waitForTimeout(300);
  const before = (await source().catch(() => '')).length;
  const spot = { x: cb.x + cb.width - 40, y: cb.y + cb.height - 80 };
  await page.touchscreen.tap(spot.x, spot.y);
  await page.waitForTimeout(80);
  await page.touchscreen.tap(spot.x, spot.y);
  await page.waitForTimeout(500);
  assert.equal((await selected()).length, 1, 'the new element is selected');
  assert.ok(before === 0 || (await source()).length > before);

  await ctx.close();
  console.log('graphTouch ok');
} finally {
  await h.close();
}
