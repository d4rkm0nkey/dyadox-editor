// A back edge keeps ELK's route around the outside: in the handbook's flow the way there (Prüfung → Klärung)
// and the way back (Klärung → Prüfung) share no stretch of line. Routes around the outside and their labels
// stay within the drawing area (state diagram of the address service example, loops left and right).
// Every edge keeps ELK's route, which keeps lines apart: in the class diagram of the example docs Bestellung → Rechnung
// and Bestellung → Bestellstatus share no stretch (our own router laid them on one line). Once an end is pinned
// (layout.json) the edge takes our own route to the box at its new place, outside the groups around neither end. Groups
// keep ELK's rectangle with the labels inside while nothing in them is pinned. Where lines cross, the shorter one gets a halo
// in the background colour that cuts a gap into the line below; forks get none. In all graphs of the checked-in docs
// (mind maps aside) every stretch of a route runs horizontally or vertically. Lines at a drawn shape (the hexagon of a
// decision) end on its outline.
// Runs the built app in a headless Chromium (tests/a11y/harness.ts); skipped without Chromium or dist/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { skipReason, startHarness } from './a11y/harness';
import { specKind } from '../src/plugins/block/block';
import { specName } from '../src/core/catalog';
import { variantSections } from '../src/plugins/graph/model';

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
  // The editor draws only what is in view, and the page still grows while other diagrams get their size. So the diagram
  // can leave the view again: bring it to the middle and go on only once it has stayed there.
  for (let i = 0, stayed = 0; i < 60 && stayed < 3; i++) {
    const found = await there.count() > 0;
    stayed = found ? stayed + 1 : 0;
    if (found) await there.evaluate((g) => g.scrollIntoView({ block: 'center' }), undefined, { timeout: 1000 }).catch(() => { stayed = 0; });
    else await page.locator('main .cm-scroller').evaluate((el) => el.scrollBy(0, 500));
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
  // Lines at a drawn shape end on its outline, not at the edge of its box: the decision Prüfung is a hexagon
  const off = await there.evaluate((g) => {
    const node = (g.getRootNode() as ShadowRoot).querySelector<HTMLElement>('.sd-node[data-id="Prüfung"]')!;
    const shape = node.querySelector<SVGPathElement>('.sd-shape path')!, nb = node.getBoundingClientRect(), z = nb.width / node.offsetWidth;
    return Array.from(g.closest('svg')!.querySelectorAll<SVGPathElement>('.sd-edge[data-from="Prüfung"] .sd-edge-line, .sd-edge[data-to="Prüfung"] .sd-edge-line'), (p) => {
      const e = p.getPointAtLength(p.closest('.sd-edge')!.getAttribute('data-from') === 'Prüfung' ? 0 : p.getTotalLength()).matrixTransform(p.getScreenCTM()!);
      const x = (e.x - nb.left) / z, y = (e.y - nb.top) / z;
      return [-1.5, 0, 1.5].some((dx) => [-1.5, 0, 1.5].some((dy) => shape.isPointInFill({ x: x + dx, y: y + dy } as DOMPoint))) ? '' : `${Math.round(x)},${Math.round(y)}`;
    }).filter(Boolean);
  });
  assert.deepEqual(off, [], 'line ends beside the hexagon');

  // A state flow with back edges and long labels in both directions
  fs.writeFileSync(path.join(h.root, 'lebenszyklus.viz'), `<flow id="states" direction="tb">
  Order received [start] -> imported: ImportedEvent
  Order received -> Dead Letter Queue [fehler]: import fails
  imported -> processed: pipeline, ProcessedEvent
  imported -> ProcessingFailed [fehler]: retry limit
  ProcessingFailed --> imported: RetryProcessingFailedJob
  ProcessingFailed --> ExportedToManual: export job or API
  processed [frage] -> Finished [ende]: corrected, out topic
  processed -> ExportedToManual: not correctable
  processed -> ExportingFailed [fehler]: broker unreachable
  ExportingFailed --> processed: RetryExportingFailedJob
  ExportedToManual -> Finished: corrected by hand
</flow>
`);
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

  fs.copyFileSync(path.resolve('fixtures/beispiel-doku/Architektur/Bestellservice/domaenenmodell.viz'), path.join(h.root, 'modell.viz'));
  fs.writeFileSync(path.join(h.root, 'Modell.md'), '# Modell\n\n![Modell](modell.viz)\n');
  /** Sample points of the line from → to lying on the line from → other, and the line's end relative to the box `to`. */
  const measureModel = async (other: string) => {
    const p3 = await h.open('#/Modell.md');
    const g = p3.locator('.sd-edge[data-from="Bestellung"][data-to="Rechnung"]').first();
    await g.waitFor();
    return g.evaluate((g, other) => {
      const svg = g.closest('svg')!;
      const [a, b] = [g, svg.querySelector(`.sd-edge[data-from="Bestellung"][data-to="${other}"]`)!]
        .map((e) => { const p = e.querySelector<SVGPathElement>('.sd-edge-line')!; return Array.from({ length: 201 }, (_, i) => p.getPointAtLength(p.getTotalLength() * i / 200)); });
      const box = (svg.getRootNode() as ShadowRoot).querySelector<HTMLElement>('.sd-node[data-id="Rechnung"]')!.style;
      const end = a[a.length - 1], [x, y, w, h] = [box.left, box.top, box.width, box.height].map(parseFloat);
      return { shared: a.filter((p) => b.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 2)).length,
        box: [x, y], endOnBox: end.x >= x - 2 && end.x <= x + w + 2 && end.y >= y - 2 && end.y <= y + h + 2 };
    }, other);
  };
  const model = await measureModel('Bestellstatus');
  assert.ok(model.shared <= 2, `Bestellung → Rechnung and Bestellung → Bestellstatus share ${model.shared} sample points`);
  fs.mkdirSync(path.join(h.root, 'modell'));
  fs.writeFileSync(path.join(h.root, 'modell/layout.json'), JSON.stringify({ modell: { Rechnung: { x: 700, y: 0 } } }));
  const pinned = await measureModel('Bestellstatus');
  assert.notDeepEqual(pinned.box, model.box, 'Rechnung pinned elsewhere');
  assert.ok(pinned.endOnBox, 'route to the pinned box ends at its new place');

  // Groups: as long as nothing in them is pinned they keep ELK's rectangle, which holds the labels inside them; our own
  // route (Kundin pinned below everything) keeps out of the groups around neither end and off their border
  fs.writeFileSync(path.join(h.root, 'verteilung.viz'), `<deployment id="verteilung">
  Kundin [person]
  Produktion:
    Cluster prod-1:
      shop:
        Ingress [lb]: nginx · :443
        Web-Shop: 2× · Vue.js
        Bestell-API: 3× · .NET 8
        Ingress -> Web-Shop
        Ingress -> Bestell-API: /api
    Datenbank-Server:
      Bestell-DB [db]
      Replik [db]
      Bestell-DB --> Replik: Streaming-Replikation (WAL-Archiv)
  Kundin -> Ingress: HTTPS
  Bestell-API -> Bestell-DB: :5432
</deployment>
`);
  fs.mkdirSync(path.join(h.root, 'verteilung'));
  fs.writeFileSync(path.join(h.root, 'verteilung/layout.json'), JSON.stringify({ verteilung: { Kundin: { x: 330, y: 1250 } } }));
  fs.writeFileSync(path.join(h.root, 'Verteilung.md'), '# Verteilung\n\n![Verteilung](verteilung.viz)\n');
  const p7 = await h.open('#/Verteilung.md');
  await p7.locator('.sd-edge-label').nth(3).waitFor();
  const groups = await p7.locator('.sd-graph').first().evaluate((g) => {
    const svg = g.querySelector('svg')!, s = svg.getBoundingClientRect(), z = s.width / svg.width.baseVal.value;
    // Groups and boxes in px of the drawing, from their style
    const [gs, ns] = ['.sd-group', '.sd-node'].map((sel) => new Map([...g.querySelectorAll<HTMLElement>(sel)]
      .map((el) => [el.dataset.id!, ['left', 'top', 'width', 'height'].map((k) => parseFloat(el.style.getPropertyValue(k)))])));
    const out: string[] = [];
    for (const [id, [x, y, w, h]] of gs) for (const e of svg.querySelectorAll<SVGGElement>('.sd-edge')) {
      const ends = [e.dataset.from!, e.dataset.to!].filter((n) => { const [nx, ny, nw, nh] = ns.get(n)!; return nx >= x && ny >= y && nx + nw <= x + w && ny + nh <= y + h; }).length;
      const p = e.querySelector<SVGPathElement>('.sd-edge-line')!, l = svg.querySelector(`foreignObject[data-line="${e.dataset.line}"] .sd-edge-label`)?.getBoundingClientRect();
      if (ends === 2 && l && ((l.left - s.left) / z < x || (l.top - s.top) / z < y || (l.right - s.left) / z > x + w || (l.bottom - s.top) / z > y + h)) out.push(`label of ${e.dataset.from} → ${e.dataset.to} outside ${id}`);
      if (!ends && Array.from({ length: 201 }, (_, i) => p.getPointAtLength(p.getTotalLength() * i / 200)).some((q) => q.x > x - 4 && q.x < x + w + 4 && q.y > y - 4 && q.y < y + h + 4)) out.push(`${e.dataset.from} → ${e.dataset.to} through ${id}`);
    }
    return out;
  });
  assert.deepEqual(groups, [], 'labels inside their group, own routes outside other groups');

  // Crossing lines: the shorter one lies on top with a halo that cuts a gap into the line below; a fork has none
  fs.writeFileSync(path.join(h.root, 'Kreuzung.md'), '# Kreuzung\n\n<flow>\n' + ['A', 'B', 'C'].flatMap((s) => ['X', 'Y', 'Z'].map((t) => `  ${s} -> ${t}\n`)).join('')
    + '</flow>\n\n<flow>\n  Start -> Eins\n  Start -> Zwei\n  Eins -> Ende\n  Zwei -> Ende\n</flow>\n');
  const p4 = await h.open('#/Kreuzung.md');
  await p4.locator('.sd-graph-edges').nth(1).waitFor();
  const halos = await p4.locator('.sd-graph-edges').evaluateAll((ss) => ss.map((s) => s.querySelectorAll('.sd-edge-halo').length));
  assert.ok(halos[0] > 0, 'halo where lines cross');
  assert.equal(halos[1], 0, 'no halo at a fork');

  // Labels are measured in the real font and broken into lines by the layout: what is drawn has the size the layout reserved
  fs.writeFileSync(path.join(h.root, 'Beschriftung.md'), '# Beschriftung\n\n<flow>\n  Antrag -> Freigabe: Betrag über 5.000 € [Freigabe nötig] nach Prüfung durch die Buchhaltung\n  Freigabe -> Ende: wartet 30 s (Timeout)\n</flow>\n');
  const p5 = await h.open('#/Beschriftung.md');
  await p5.locator('.sd-edge-label').nth(1).waitFor();
  const labels = await p5.locator('foreignObject').evaluateAll((fos) => fos.map((fo) => {
    const l = fo.querySelector<HTMLElement>('.sd-edge-label')!;
    return { w: +fo.getAttribute('width')! - 20, h: +fo.getAttribute('height')! - 20, dw: l.offsetWidth, dh: l.offsetHeight, lines: l.textContent!.split('\n') };
  }));
  assert.ok(labels[0].lines.length > 1 && labels[0].lines.some((l) => l.includes('5.000 €')), JSON.stringify(labels[0]));
  for (const l of labels) assert.ok(Math.abs(l.w - l.dw) <= 1.5 && Math.abs(l.h - l.dh) <= 1.5, `computed and drawn size agree: ${JSON.stringify(l)}`);
  // A label wider than the boxes on a line at the left edge stays inside the drawing area
  fs.writeFileSync(path.join(h.root, 'Breit.md'), '# Breit\n\n<flow direction="tb">\n  Neu -> Bezahlt: Zahlung eingegangen [Betrag über 5.000 €] / Lager und Buchhaltung informieren\n</flow>\n');
  const p6 = await h.open('#/Breit.md');
  await p6.locator('.sd-edge-label').first().waitFor();
  const out = await p6.locator('.sd-graph').first().evaluate((g) => {
    const b = g.getBoundingClientRect(), l = g.querySelector('.sd-edge-label')!.getBoundingClientRect();
    return { left: l.left - b.left, top: l.top - b.top, right: b.right - l.right, bottom: b.bottom - l.bottom };
  });
  assert.ok(Object.values(out).every((d) => d >= 0), `label inside the drawing area: ${JSON.stringify(out)}`);

  // Every stretch of every route runs horizontally or vertically: all graphs of the checked-in docs, gathered on one
  // page per docs folder. Mind maps (radial) draw straight lines from center to center and are left out.
  for (const docs of ['handbuch', 'handbook-en', 'beispiel-doku', 'format-1']) {
    const hd = docs === 'handbuch' ? h : await startHarness(dist, path.resolve('fixtures', docs));
    try {
      const files = fs.readdirSync(hd.root, { recursive: true, encoding: 'utf8' });
      const read = (f: string) => fs.readFileSync(path.join(hd.root, f), 'utf8');
      const types = files.filter((f) => f.endsWith('.plugin.yaml')).map(read)
        .filter((s) => specKind(s) === 'graph' && !/^layout:\s*radial/m.test(s)).map(specName);
      const block = () => new RegExp(`^<(${types.join('|')})\\b(?![^>]*layout="radial")[^>]*>[\\s\\S]*?^</\\1>`, 'gm');
      const blocks = files.filter((f) => f.endsWith('.md')).flatMap((f) => read(f).match(block()) ?? []);
      const viz = files.filter((f) => f.endsWith('.viz') && block().test(read(f)));
      // a diagram with variants draws one drawing per variant (the lines between the tags)
      const expected = [...blocks, ...viz.map((f) => read(f).match(block())![0])]
        .reduce((n, b) => n + Math.max(1, variantSections(b.split('\n').slice(1, -1)).length), 0);
      fs.writeFileSync(path.join(hd.root, 'All.md'), ['# All', ...blocks, ...viz.map((f) => `![](${f.split(path.sep).join('/')})`)].join('\n\n') + '\n');
      const page = await hd.open('#/All.md', { mode: 'read' });
      // Tall enough for every diagram to be in view (the editor only draws what is)
      await page.setViewportSize({ width: 1400, height: 60000 });
      const graphs = page.locator('.sd-graph-edges');
      // All drawn and none being drawn again (a diagram is redrawn hidden beside the old drawing)
      const drawn = () => graphs.evaluateAll((ss) => ss.filter((s) => s.parentElement!.style.visibility !== 'hidden').length === ss.length && ss.length);
      for (let i = 0; i < 80 && await drawn() !== expected; i++) await page.waitForTimeout(250);
      assert.equal(await drawn(), expected, `${docs}: all diagrams drawn`);
      const slanted = await graphs.evaluateAll((svgs) => svgs.flatMap((s) => [...s.querySelectorAll('.sd-edge')].flatMap((g) => {
        // Bends of the route: start, the control point of each rounded corner, end
        const cmds = [...g.querySelector('.sd-edge-line')!.getAttribute('d')!.matchAll(/([MLQ])([^MLQ]*)/g)].map(([, c, a]) => ({ c, n: a.trim().split(/[ ,]+/).map(Number) }));
        const pts = [...cmds.filter((c) => c.c !== 'L').map((c) => c.n.slice(0, 2)), cmds[cmds.length - 1].n.slice(-2)];
        return pts.slice(1).flatMap(([x, y], i) => {
          const dx = x - pts[i][0], dy = y - pts[i][1];
          return Math.abs(dx) >= 0.5 && Math.abs(dy) >= 0.5 ? [`${g.getAttribute('data-from')} → ${g.getAttribute('data-to')}: ${Math.round(Math.atan2(Math.abs(dy), Math.abs(dx)) * 180 / Math.PI)}° over ${Math.round(Math.hypot(dx, dy))} px`] : [];
        });
      })));
      assert.deepEqual(slanted, [], `${docs}: slanted stretches`);
    } finally {
      if (hd !== h) await hd.close();
    }
  }
  console.log('backEdge: ok');
} finally {
  await h.close();
}
