// Diagrams wider than the text column shrink to fit, down to MIN_FIT_SCALE; wider ones show a fade and "Enlarge",
// which opens the full screen. Narrow diagrams stay at natural size. Clicks still hit the right element.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';
import { MIN_FIT_SCALE } from '../src/plugins/graph/css';

const dist = path.resolve('dist');
const skip = skipReason(dist);
if (skip) {
  console.log(`wideDiagram: skipped (${skip})`);
  process.exit(0);
}

// With a shortcut over the whole length, as such flows are not wrapped into rows (elkLayout): a long chain stays one wide row
const chain = (n: number) => `<flow>\n${Array.from({ length: n - 1 }, (_, i) => `  Step ${i + 1} -> Step ${i + 2}`).join('\n')}\n  Step 1 -> Step ${n}\n</flow>`;

const h = await startHarness(dist, path.resolve('fixtures/handbuch'));
try {
  fs.writeFileSync(path.join(h.root, 'Wide.viz'), chain(24));
  // A wide table at the end: on narrow screens it scrolls in its own box, the page does not
  const table = `| ${Array.from({ length: 12 }, (_, i) => `Column ${i + 1}`).join(' | ')} |\n|${'---|'.repeat(12)}\n| ${Array.from({ length: 12 }, () => 'Some cell text').join(' | ')} |`;
  fs.writeFileSync(path.join(h.root, 'Wide.md'), `# Wide\n\n${chain(3)}\n\n${chain(10)}\n\n${chain(24)}\n\n![Embedded](Wide.viz)\n\n${table}\n`);
  const page = await h.open('#/Wide.md', { mode: 'read' });
  await page.waitForTimeout(1500);
  const blocks = page.locator('main .cm-lp-block');
  assert.equal(await blocks.count(), 4, 'four diagrams');
  const measure = (i: number) => blocks.nth(i).evaluate((b) => {
    const body = b.querySelector<HTMLElement>('.cm-lp-body')!;
    const g = b.querySelector('sd-flow')!.shadowRoot!.querySelector<HTMLElement>('.sd-graph')!;
    return {
      w: parseFloat(g.style.getPropertyValue('--sd-w')),
      col: body.clientWidth,
      scale: g.getBoundingClientRect().width / g.offsetWidth,
      // below the drawing only the step player bar (plugins/spotlight.ts)
      bottom: body.getBoundingClientRect().bottom - (g.parentNode!.querySelector('.sd-play') ?? g).getBoundingClientRect().bottom,
      overflow: body.scrollWidth - body.clientWidth,
      more: !b.querySelector<HTMLElement>('.cm-lp-more')!.hidden,
    };
  });
  const [narrow, mid, wide] = [await measure(0), await measure(1), await measure(2)];
  assert.ok(narrow.w < narrow.col, `narrow fits (${narrow.w} < ${narrow.col})`);
  assert.equal(narrow.scale, 1, 'a narrow diagram is not enlarged');
  assert.ok(!narrow.more, 'no fade at a narrow diagram');
  assert.ok(mid.w > mid.col && mid.w * MIN_FIT_SCALE < mid.col, `mid needs a little shrinking (${mid.w} at ${mid.col})`);
  assert.ok(Math.abs(mid.scale - mid.col / mid.w) < 0.01, `scale ${mid.scale} is column / width`);
  assert.ok(mid.overflow <= 0, 'the shrunk diagram does not stick out');
  assert.ok(!mid.more, 'no fade when it fits after shrinking');
  assert.ok(wide.w * MIN_FIT_SCALE > wide.col, `wide stays too wide (${wide.w} at ${wide.col})`);
  assert.ok(Math.abs(wide.scale - MIN_FIT_SCALE) < 0.001, 'shrinking stops at the minimum');
  for (const m of [narrow, mid, wide]) assert.ok(m.bottom < 12, `no empty space below the diagram (${m.bottom}px)`);
  assert.ok(wide.overflow > 0 && wide.more, 'fade and button while it scrolls');
  // A flat diagram: "Enlarge" sits below the drawing and covers no node
  assert.equal(await blocks.nth(2).evaluate((b) => {
    const r = b.querySelector('.cm-lp-more button')!.getBoundingClientRect();
    return [...b.querySelector('sd-flow')!.shadowRoot!.querySelectorAll('.sd-node')].filter((n) => {
      const q = n.getBoundingClientRect();
      return q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top;
    }).length;
  }), 0, 'the button covers no node');

  // An embedded .viz scrolls in its own element
  assert.ok(await blocks.nth(3).locator('.cm-lp-more').isVisible(), 'fade at a wide embedded .viz');

  // Scrolled to the end: no fade
  await blocks.nth(2).locator('.cm-lp-body').evaluate((b) => { b.scrollLeft = b.scrollWidth; });
  await page.waitForTimeout(100);
  assert.ok(await blocks.nth(2).locator('.cm-lp-more').isHidden(), 'no fade at the right end');
  await blocks.nth(2).locator('.cm-lp-body').evaluate((b) => { b.scrollLeft = 0; });

  // Readable width (the default): text column of 660px; wide diagrams stick out of it, narrow ones stay at its left edge
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(500);
  const text = await page.locator('main .cm-line').first().evaluate((l) => {
    const r = l.getBoundingClientRect(); const s = getComputedStyle(l);
    return { left: r.left + parseFloat(s.paddingLeft), right: r.right - parseFloat(s.paddingRight) };
  });
  assert.equal(Math.round(text.right - text.left), 660, 'text column at 1440px');
  const graphBox = (i: number) => blocks.nth(i).evaluate((b) => b.querySelector('sd-flow')!.shadowRoot!.querySelector('.sd-graph')!.getBoundingClientRect().toJSON() as DOMRect);
  const [small, big] = [await graphBox(0), await graphBox(2)];
  assert.ok(small.left >= text.left && small.left - text.left < 20 && small.right < text.right, `narrow diagram at the text edge (${small.left} at ${text.left})`);
  assert.ok(big.left < text.left - 100 && big.right > text.right + 100, `wide diagram sticks out on both sides (${big.left}..${big.right} at ${text.left}..${text.right})`);
  assert.ok((await measure(2)).col > text.right - text.left + 200, 'diagrams shrink to the wider area, not to the text column');
  for (const width of [1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(500);
    const over = await page.evaluate(() => {
      const s = document.querySelector<HTMLElement>('main .cm-scroller')!;
      return Math.max(s.scrollWidth - s.clientWidth, document.documentElement.scrollWidth - innerWidth);
    });
    assert.ok(over <= 0, `no sideways scrolling at ${width}px (${over}px)`);
  }
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.waitForTimeout(500);

  // A click in the shrunk diagram hits the element under the pointer
  const flow = blocks.nth(2).locator('sd-flow');
  await flow.evaluate((f) => f.shadowRoot!.addEventListener('click', (e) => {
    (window as unknown as { hit?: string }).hit = (e.composedPath()[0] as Element).closest<HTMLElement>('.sd-node')?.dataset.id;
  }));
  const node = flow.locator('.sd-node[data-id="Step 3"]');
  const r = (await node.boundingBox())!;
  await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  assert.equal(await page.evaluate(() => (window as unknown as { hit?: string }).hit), 'Step 3', 'the click hits the right element');

  // "Enlarge" (keyboard) opens the full screen at natural size
  await blocks.nth(2).getByRole('button', { name: 'Vergrößern' }).focus();
  await page.keyboard.press('Enter');
  const fs_ = page.locator('.sd-fs');
  await fs_.waitFor();
  // the shown drawing: a redraw builds the new one hidden next to it for a moment
  assert.equal(await fs_.locator('.sd-graph:not([style*="visibility: hidden"])').evaluate((g) => getComputedStyle(g).transform), 'none', 'no shrinking in the full screen');
  await page.context().close();

  // A journey is an HTML grid: it shrinks the same way, then fades, and its row names stay when scrolled
  fs.writeFileSync(path.join(h.root, 'Journey.md'), `# Journey\n\n<journey>\n${Array.from({ length: 12 }, (_, i) => `  Phase ${i + 1}\n    Do: something`).join('\n')}\n</journey>\n`);
  const jp = await h.open('#/Journey.md', { mode: 'read' });
  const jb = jp.locator('main .cm-lp-block').first();
  const grid = () => jb.evaluate((b) => {
    const body = b.querySelector<HTMLElement>('.cm-lp-body')!;
    const jr = b.querySelector('sd-journey, journey')!.shadowRoot!.querySelector<HTMLElement>('.jr')!;
    return { zoom: Number(getComputedStyle(jr).zoom), shift: jr.querySelector('.rh')!.getBoundingClientRect().left - body.getBoundingClientRect().left };
  });
  assert.equal((await grid()).zoom, MIN_FIT_SCALE, 'the journey shrinks down to the minimum');
  assert.ok(await jb.locator('.cm-lp-more').isVisible(), 'fade at a journey that is still too wide');
  await jb.locator('.cm-lp-body').evaluate((b) => { b.scrollLeft = 300; });
  assert.ok(Math.abs((await grid()).shift) < 1, 'the row names stay at the left edge');
  await jp.context().close();

  // `width:` in the front matter wins over the setting; the menu "…" writes and removes it, read mode leaves the file alone
  const body = '# Own width\n\nSome text that is long enough to fill a whole line of the text column, and then some more words to be sure it wraps.\n';
  fs.writeFileSync(path.join(h.root, 'Full.md'), `---\nwidth: full\n---\n${body}`);
  fs.writeFileSync(path.join(h.root, 'Plain.md'), body);
  const column = async (hash: string, mode: 'edit' | 'read') => {
    const p = await h.open(hash, { mode });
    await p.setViewportSize({ width: 1440, height: 900 });
    await p.waitForTimeout(300);
    const w = await p.locator('main .cm-content').evaluate((c) => c.getBoundingClientRect().width);
    return { p, w };
  };
  const full = await column('#/Full.md', 'read');
  const plainRead = await column('#/Plain.md', 'read');
  assert.ok(full.w > plainRead.w + 300, `width: full gives a wider column (${full.w} > ${plainRead.w})`);
  // Read mode: the entries are off and the file stays unchanged
  const more = (p: typeof full.p) => p.getByRole('button', { name: 'Weitere Einstellungen' });
  await more(plainRead.p).click();
  assert.ok(await plainRead.p.getByRole('menuitemradio', { name: 'Voll' }).isDisabled(), 'disabled in read mode');
  await full.p.context().close();
  await plainRead.p.context().close();
  const plain = await column('#/Plain.md', 'edit');
  const file = () => fs.readFileSync(path.join(h.root, 'Plain.md'), 'utf8');
  const until = async (want: string) => { for (let i = 0; i < 40 && file() !== want; i++) await plain.p.waitForTimeout(100); assert.equal(file(), want); };
  await more(plain.p).click();
  await plain.p.getByRole('menuitemradio', { name: 'Voll' }).click();
  await until(`---\nwidth: full\n---\n\n${body}`);
  assert.ok(await plain.p.locator('main .cm-content').evaluate((c) => c.getBoundingClientRect().width) > plain.w + 300, 'the page widens right away');
  await more(plain.p).click();
  assert.equal(await plain.p.getByRole('menuitemradio', { name: 'Voll' }).getAttribute('aria-checked'), 'true');
  await plain.p.getByRole('menuitemradio', { name: 'Standard (Lesbar)' }).click();
  await until(body);
  await plain.p.context().close();

  // Columns wrap into rows in a narrow page column instead of breaking words; four still fit the readable width
  const kpi = '<kpi label="Darstellungsarten" value="13"></kpi>';
  fs.writeFileSync(path.join(h.root, 'Cols.md'), `# Cols\n\n<columns>\n${kpi.repeat(3)}\n</columns>\n\n<columns>\n${'<card>A</card>'.repeat(4)}\n</columns>\n`);
  const cp = await h.open('#/Cols.md', { mode: 'read' });
  const rows = (i: number) => cp.locator('main sd-columns').nth(i).evaluate((c) =>
    new Set([...c.shadowRoot!.querySelector('.cols')!.children].map((e) => Math.round(e.getBoundingClientRect().top))).size);
  const labelLines = () => cp.locator('main sd-kpi, main kpi').first().evaluate((k) => {
    const l = (k.shadowRoot ?? k).querySelector<HTMLElement>('.kpi-label')!;
    return Math.round(l.getBoundingClientRect().height / parseFloat(getComputedStyle(l).lineHeight));
  });
  await cp.setViewportSize({ width: 1440, height: 900 });
  await cp.waitForTimeout(500);
  assert.deepEqual([await rows(0), await rows(1)], [1, 1], 'three KPIs and four cards in one row at the readable width');
  await cp.setViewportSize({ width: 768, height: 900 });
  await cp.waitForTimeout(500);
  assert.equal(await rows(0), 2, 'KPIs wrap into two rows in a narrow page column');
  assert.equal(await labelLines(), 1, 'the label stays on one line');
  await cp.context().close();
} finally {
  await h.close();
}
console.log('wideDiagram: ok');
