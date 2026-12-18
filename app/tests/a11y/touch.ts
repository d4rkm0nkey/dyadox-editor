// Fingers for the browser tests: touch gestures through the DevTools protocol (Playwright itself only taps).
import type { Page } from 'playwright-core';

export type Point = { x: number; y: number };

/** Points from `a` to `b` in `n` steps: the path of one finger. */
export const line = (a: Point, b: Point, n = 12): Point[] => Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }));

/** Returns `touch(fingers)`: plays one path per finger at the same time, then lifts them all. */
export async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return async (paths: Point[][]) => {
    const at = (i: number) => paths.map((f, id) => ({ ...f[Math.min(i, f.length - 1)], id }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
    for (let i = 1; i < Math.max(...paths.map((f) => f.length)); i++) {
      await page.waitForTimeout(16);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(400);
  };
}

/** Phone-sized page with touch, in German. */
export async function phone(browser: import('playwright-core').Browser) {
  const ctx = await browser.newContext({ locale: 'de', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log(`page error: ${e.message}`));
  return page;
}
