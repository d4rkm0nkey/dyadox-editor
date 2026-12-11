// A drag the system cancels (pointercancel: a touch gesture, a dialog, the pointer leaving the window) ends cleanly
// in the diagram editors: nothing is saved, no drag state is left, and the release afterwards changes nothing.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from 'playwright-core';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`dragCancel: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
const open = (page: Page, file: string) =>
  page.evaluate((f) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: f, start: 0 } })), file);
// The mouse of Playwright's Chromium has pointer id 1
const cancel = (at: Locator) => at.dispatchEvent('pointercancel', { pointerId: 1, isPrimary: true, bubbles: true, composed: true });

try {
  // Timeline: a cancelled bar drag leaves the bar where it was
  {
    const file = path.join(h.root, 'Plan.viz');
    const text = '<timeline id="t" year="2026">\n  == Team ==\n  Alpha: Jan–Feb\n</timeline>\n';
    fs.writeFileSync(file, text);
    const page = await h.open('#/Darstellungen/Zeitachse.md');
    await open(page, 'Plan.viz');
    const bar = page.locator('.te .bar[data-i]', { hasText: 'Alpha' });
    await bar.waitFor();
    const b = (await bar.boundingBox())!;
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + b.width * 1.5, y, { steps: 8 });
    await cancel(bar);
    assert.equal(await page.locator('.te .tl.dragging, .te .drag-info').count(), 0, 'timeline: no drag state after the cancel');
    await page.mouse.move(x + b.width * 2, y, { steps: 3 });
    await page.mouse.up();
    await page.waitForTimeout(1000);
    assert.equal(fs.readFileSync(file, 'utf8'), text, 'timeline: the cancelled drag saved nothing');
    const b2 = (await bar.boundingBox())!;
    assert.ok(Math.abs(b2.x - b.x) < 2, `timeline: the bar is back in its place (${b.x} → ${b2.x})`);
    await page.context().close();
  }

  // Board: a cancelled move puts the tile back and saves nothing
  {
    const page = await h.open('#/Darstellungen/Bausteine.md');
    await open(page, 'Darstellungen/Bausteine/lagebild.viz');
    const item = page.locator('.be .board-item[data-key="k3"]');
    await item.waitFor();
    const layout = () => (fs.existsSync(path.join(h.root, 'Darstellungen/Bausteine/lagebild/layout.json')) ? fs.readFileSync(path.join(h.root, 'Darstellungen/Bausteine/lagebild/layout.json'), 'utf8') : '');
    const viz = () => fs.readFileSync(path.join(h.root, 'Darstellungen/Bausteine/lagebild.viz'), 'utf8');
    const saved = [layout(), viz()];
    await item.hover();
    const start = (await item.boundingBox())!;
    const bar = (await item.locator('.bi-bar').boundingBox())!;
    const gx = bar.x + 20, gy = bar.y + bar.height / 2;
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    await page.mouse.move(gx + 120, gy + 60, { steps: 6 });
    await cancel(item.locator('.bi-bar'));
    assert.equal(await page.locator('.be .board-item.dragging, .be .board .guide').count(), 0, 'board: no drag state after the cancel');
    await page.mouse.up();
    await page.waitForTimeout(1000);
    const end = (await item.boundingBox())!;
    assert.ok(Math.abs(end.x - start.x) < 2 && Math.abs(end.y - start.y) < 2, `board: the tile is back in its place (${start.x},${start.y} → ${end.x},${end.y})`);
    assert.deepEqual([layout(), viz()], saved, 'board: the cancelled drag saved nothing');
    await page.context().close();
  }

  // Graph: a cancelled pan ends panning
  {
    const file = path.join(h.root, 'Pan.viz');
    fs.writeFileSync(file, '<flow id="p">\n  A -> B\n</flow>\n');
    const page = await h.open('#/Darstellungen/Diagramme.md');
    await open(page, 'Pan.viz');
    const canvas = page.locator('.ge .canvas');
    await page.locator('.ge .sd-node[data-id="B"]').first().waitFor();
    const c = (await canvas.boundingBox())!;
    await page.mouse.move(c.x + c.width - 20, c.y + c.height - 20);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(c.x + c.width - 60, c.y + c.height - 50, { steps: 4 });
    assert.equal(await page.locator('.ge .canvas.panning').count(), 1, 'graph: the middle button pans');
    await cancel(canvas);
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.ge .canvas.panning').count(), 0, 'graph: the cancel ends panning');
    await page.mouse.up({ button: 'middle' });
    await page.context().close();
  }
  console.log('dragCancel ok');
} finally {
  await h.close();
}
