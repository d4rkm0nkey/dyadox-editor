// A connection from an element to itself is drawn as a loop with its label beside the element, crosses no
// other element, and can be selected and deleted in the diagram editor like any other connection.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`selfLoop: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const file = path.join(h.root, 'Darstellungen/Diagramme.md');
  const raw = fs.readFileSync(file, 'utf8').replace('  Kunde --< Bestellung: gibt auf\n', '  Kunde --< Bestellung: gibt auf\n  Position --< Position: Stückliste\n');
  fs.writeFileSync(file, raw);
  const page = await h.open('#/Darstellungen/Diagramme.md');
  for (const [id, text] of [['Position', 'Stückliste'], ['Klärung', 'Rückfrage']]) {
    const loop = page.locator(`.sd-edge[data-from="${id}"][data-to="${id}"]`).first();
    // The editor draws only what is in view: scroll down until the diagram is there
    for (let i = 0; i < 40 && !(await loop.count()); i++) {
      await page.locator('main .cm-scroller').evaluate((el) => el.scrollBy(0, 500));
      await page.waitForTimeout(300);
    }
    await loop.scrollIntoViewIfNeeded();
    assert.match((await loop.locator('.sd-edge-line').getAttribute('d')) ?? '', /^M.+L/, `${id}: loop path`);
    // Labels are moved above all lines, out of the edge's group. Neither the loop nor its label overlaps
    // another element of the same diagram, and no other line runs through the loop or its label.
    const { label, clash, crossed } = await loop.evaluate((g, id) => {
      const lab = g.closest('svg')!.querySelector(`foreignObject[data-line="${g.getAttribute('data-line')}"] .sd-edge-label`)!;
      const boxes = [g.querySelector('.sd-edge-line')!.getBoundingClientRect(), lab.getBoundingClientRect()];
      const clash = [...g.closest('.sd-graph')!.querySelectorAll<HTMLElement>('.sd-node')].filter((n) => n.dataset.id !== id)
        .filter((n) => { const r = n.getBoundingClientRect(); return boxes.some((b) => b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom); })
        .map((n) => n.dataset.id);
      const b = { left: Math.min(...boxes.map((r) => r.left)), right: Math.max(...boxes.map((r) => r.right)), top: Math.min(...boxes.map((r) => r.top)), bottom: Math.max(...boxes.map((r) => r.bottom)) };
      const crossed = [...g.closest('svg')!.querySelectorAll<SVGPathElement>('.sd-edge-line')].filter((p) => !g.contains(p)).filter((p) => {
        const len = p.getTotalLength(), m = p.getScreenCTM()!;
        return Array.from({ length: 101 }, (_, i) => p.getPointAtLength(len * i / 100).matrixTransform(m))
          .some((q) => q.x > b.left + 1 && q.x < b.right - 1 && q.y > b.top + 1 && q.y < b.bottom - 1);
      }).map((p) => p.parentElement!.getAttribute('data-line'));
      return { label: lab.textContent, clash, crossed };
    }, id);
    assert.equal(label, text, `${id}: label`);
    assert.deepEqual(crossed, [], `${id}: no other line runs through the loop or its label`);
    assert.deepEqual(clash, [], `${id}: loop crosses no other element`);
  }

  const start = raw.indexOf('<states>');
  await page.evaluate((start) => window.dispatchEvent(new CustomEvent('sd-open', { detail: { kind: 'plugin', file: 'Darstellungen/Diagramme.md', start } })), start);
  const loop = page.locator('.sd-graph-edit .sd-edge[data-from="Klärung"][data-to="Klärung"]');
  await loop.waitFor();
  // Click the middle of the loop line
  await loop.scrollIntoViewIfNeeded();
  const mid = await loop.locator('.sd-edge-hit').evaluate((p: SVGPathElement) => {
    const m = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM()!);
    return { x: m.x, y: m.y };
  });
  await page.mouse.click(mid.x, mid.y);
  await page.locator('.sd-graph-edit .sd-edge.sd-selected[data-from="Klärung"][data-to="Klärung"]').waitFor();
  await page.keyboard.press('Delete');
  await page.waitForTimeout(1500);
  const after = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(after, /Klärung -> Klärung/, 'the selected loop is deleted');
  assert.match(after, /Klärung --> Storniert/, 'only the loop');
  await page.context().close();
} finally {
  await h.close();
}
console.log('selfLoop: ok');
