// Line and area chart (<bars form="line|area">, plugins/charts.ts) on the axes of the columns, and the sparkline
// of a KPI (filter |sparkline, plugins/graph/spec.ts). The browser part runs the built app in a headless Chromium
// (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fillHtml } from '../src/plugins/graph/spec';
import { canonicalKeyword } from '../src/core/i18n/keywords';
import { setDocLang } from '../src/core/i18n/docLang';
import { skipReason, startHarness } from './a11y/harness';

// Keywords in both languages
assert.equal(canonicalKeyword('barsForm', 'Linie'), 'line');
assert.equal(canonicalKeyword('barsForm', 'fläche'), 'area');

// Sparkline points in a 100 × 24 box: lowest value at the bottom, highest at the top, German numbers in a German doc
setDocLang('de');
assert.equal(fillHtml('{{h|sparkline}}', { h: '1.000, 3.000, 2.000' }), '0,24 50,0 100,12');
assert.equal(fillHtml('{{h|verlauf}}', { h: '5; 5' }), '0,24 100,24', 'a flat line, German filter name');
setDocLang('en');

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`lineChart: skipped (${skip})`);
  process.exit(0);
}

const h = await startHarness(dist, path.resolve('fixtures/handbook-en'));
try {
  fs.writeFileSync(path.join(h.root, 'Lines.md'), `# Lines

<bars form="line" series="A, B" height="100">
  Mon: 10, 40
  Tue: 20, 30
  Wed: 30
</bars>

<bars form="area">
  Mon: 10
  Tue: 50
</bars>

<kpi label="Load" value="3" history="1, 3, 2"></kpi>
`);
  const page = await h.open('#/Lines.md', { mode: 'read' });
  await page.waitForTimeout(1500);
  const charts = page.locator('main sd-bars');
  const shape = (i: number) => charts.nth(i).evaluate((el) => {
    const r = el.shadowRoot!;
    return {
      lines: [...r.querySelectorAll('polyline')].map((p) => p.getAttribute('points')),
      areas: r.querySelectorAll('polygon').length,
      columns: r.querySelectorAll('.seg').length,
      ticks: [...r.querySelectorAll('.ax span')].map((s) => s.textContent),
      labels: [...r.querySelectorAll('.xl span')].map((s) => s.textContent),
    };
  });
  // One line per series through the middle of each slot; a series without a value in a row skips it. Axis from 0 to 40.
  const line = await shape(0);
  assert.deepEqual(line.lines, ['0.5,75 1.5,50 2.5,25', '0.5,0 1.5,25'], 'points per series on the axis of the columns');
  assert.equal(line.areas, 0);
  assert.equal(line.columns, 0, 'no columns');
  assert.deepEqual(line.ticks, ['0', '10', '20', '30', '40']);
  assert.deepEqual(line.labels, ['Mon', 'Tue', 'Wed']);
  const area = await shape(1);
  assert.equal(area.areas, 1, 'area fills below the line');
  assert.equal(area.lines.length, 1);

  // Hover: a single line shows the guide at its value
  const slot = charts.nth(1).locator('.col').nth(1);
  await slot.hover();
  const guide = await charts.nth(1).evaluate((el) => {
    const g = el.shadowRoot!.querySelector<HTMLElement>('.guide')!;
    return { hidden: g.hidden, text: g.textContent };
  });
  assert.deepEqual(guide, { hidden: false, text: '50' });

  // KPI with history: a small line over the full width
  const spark = await page.locator('main sd-kpi').evaluate((el) => el.shadowRoot!.querySelector('.kpi-spark polyline')?.getAttribute('points'));
  assert.equal(spark, '0,24 50,0 100,12');
} finally {
  await h.close();
}
console.log('lineChart: ok');
