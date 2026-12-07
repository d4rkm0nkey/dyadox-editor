// A back edge keeps ELK's route around the outside: in the handbook's flow the way there (Prüfung → Klärung)
// and the way back (Klärung → Prüfung) share no stretch of line. Routes around the outside and their labels
// stay within the drawing area (state diagram of the address service example, loops left and right).
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`backEdge: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  const page = await h.open('#/Darstellungen/Diagramme.md');
  const there = page.locator('.sd-edge[data-from="Prüfung"][data-to="Klärung"]').first();
  for (let i = 0; i < 40 && !(await there.count()); i++) {
    await page.locator('main .cm-scroller').evaluate((el) => el.scrollBy(0, 500));
    await page.waitForTimeout(300);
  }
  const shared = await there.evaluate((g) => {
    const back = g.closest('svg')!.querySelector<SVGPathElement>('.sd-edge[data-from="Klärung"][data-to="Prüfung"] .sd-edge-line')!;
    const [a, b] = [g.querySelector<SVGPathElement>('.sd-edge-line')!, back]
      .map((p) => Array.from({ length: 201 }, (_, i) => p.getPointAtLength(p.getTotalLength() * i / 200)));
    // Points of one line lying on the other (apart from a few px at the shared boxes)
    return a.filter((p) => b.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 2)).length;
  });
  assert.ok(shared <= 2, `way there and way back share ${shared} sample points`);

  fs.copyFileSync(path.resolve('fixtures/beispiel-doku-lokal/Architektur/LoanService/lebenszyklus.viz'), path.join(h.root, 'lebenszyklus.viz'));
  fs.writeFileSync(path.join(h.root, 'Lebenszyklus.md'), '# Lebenszyklus\n\n![Zustände](lebenszyklus.viz)\n');
  const p2 = await h.open('#/Lebenszyklus.md');
  const svg = p2.locator('.sd-graph-edges').first();
  await svg.waitFor();
  const outside = await svg.evaluate((s: SVGSVGElement) => {
    const box = s.getBoundingClientRect(), m = s.getScreenCTM()!;
    // Sample points of each line and corners of each label, tagged with their edge
    const pts = [
      ...[...s.querySelectorAll<SVGPathElement>('.sd-edge-line')].flatMap((p) => Array.from({ length: 101 },
        (_, i) => ({ el: p as Element, q: p.getPointAtLength(p.getTotalLength() * i / 100).matrixTransform(m) }))),
      ...[...s.querySelectorAll('.sd-edge-label')].flatMap((l) => {
        const r = l.getBoundingClientRect();
        return [{ el: l, q: { x: r.left, y: r.top } }, { el: l, q: { x: r.right, y: r.bottom } }];
      }),
    ];
    return [...new Set(pts.filter(({ q }) => q.x < box.left - 1 || q.x > box.right + 1 || q.y < box.top - 1 || q.y > box.bottom + 1)
      .map(({ el }) => el.closest('[data-line]')!.getAttribute('data-from') + ' → ' + el.closest('[data-line]')!.getAttribute('data-to')))];
  });
  assert.deepEqual(outside, [], 'lines and labels within the drawing area');
  console.log('backEdge: ok');
} finally {
  await h.close();
}
