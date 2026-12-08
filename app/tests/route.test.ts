// Edge routes around boxes (plugins/graph/route.ts). Sizes from the system context example.
import assert from 'node:assert/strict';
import { orthoRoute, segmentHits, placeLabels, bends, isBackEdge, layerRoutes, type Rect, type P } from '../src/plugins/graph/route';

const webShop: Rect = { x: 126, y: 245, w: 182, h: 70 };
const orders: Rect = { x: 208, y: 383, w: 167, h: 69 };
const warehouse: Rect = { x: 180, y: 511, w: 223, h: 69 };
const keycloak: Rect = { x: 41, y: 647, w: 149, h: 50 };
const payment: Rect = { x: 287, y: 745, w: 169, h: 115 };
const parcel: Rect = { x: 497, y: 745, w: 150, h: 50 };
const customer: Rect = { x: 139, y: 28, w: 156, h: 69 };
const all = [webShop, orders, warehouse, keycloak, payment, parcel, customer];
const others = (...ex: Rect[]) => all.filter((r) => !ex.includes(r));
const clearOf = (pts: P[], obs: Rect[]) => pts.slice(0, -1).every((p, i) => obs.every((o) => !segmentHits(p, pts[i + 1], o)));

// Web shop → Keycloak: straight down, passing the warehouse on the left
const k = orthoRoute(webShop, keycloak, others(webShop, keycloak))!;
assert.ok(k, 'route found');
assert.equal(bends(k), 0, JSON.stringify(k));
assert.equal(k[0].y, webShop.y + webShop.h);
assert.equal(k[k.length - 1].y, keycloak.y);
assert.ok(clearOf(k, others(webShop, keycloak)));

// Web shop → payment provider: order service and warehouse lie in between → around them, at most 2 bends
const z = orthoRoute(webShop, payment, others(webShop, payment))!;
assert.ok(z);
assert.ok(bends(z) <= 2, JSON.stringify(z));
assert.ok(clearOf(z, others(webShop, payment)));

// Customer → web shop: straight
assert.equal(bends(orthoRoute(customer, webShop, others(customer, webShop))!), 0);

// Side by side (RIGHT): straight horizontally
const l: Rect = { x: 0, y: 0, w: 100, h: 50 }, r: Rect = { x: 300, y: 10, w: 100, h: 50 };
const h = orthoRoute(l, r, [], 'RIGHT')!;
assert.equal(bends(h), 0);
assert.equal(h[0].x, 100);
assert.equal(h[1].x, 300);

// No route if the target is blocked all around
const box: Rect = { x: 400, y: 400, w: 60, h: 40 };
const wall = [{ x: 330, y: 330, w: 200, h: 20 }, { x: 330, y: 450, w: 200, h: 20 }, { x: 330, y: 330, w: 20, h: 140 }, { x: 510, y: 330, w: 20, h: 140 }];
assert.equal(orthoRoute(l, box, wall), null);

// The label covers no box if there is a free spot
const [lp] = placeLabels([{ pts: z, w: 110, h: 18 }], others(webShop, payment));
assert.ok(!others(webShop, payment).some((o) => lp.x + 55 > o.x && lp.x - 55 < o.x + o.w && lp.y + 9 > o.y && lp.y - 9 < o.y + o.h), JSON.stringify(lp));

// Fast enough for dragging (recomputed every frame)
const t0 = performance.now();
for (let i = 0; i < 50; i++) orthoRoute(webShop, payment, others(webShop, payment));
assert.ok((performance.now() - t0) / 50 < 5, 'under 5 ms per edge');

console.log('route: ok', JSON.stringify(z));

// Place labels together: each centered on its own line, never beside it. Two lines running in parallel at the same
// height do not get the same spot (the second moves along its line), no label ends up on a box
{
  const { labelSize } = await import('../src/plugins/graph/route');
  const box: Rect = { x: 180, y: 80, w: 60, h: 40 };
  const l1 = [{ x: 0, y: 100 }, { x: 400, y: 100 }];
  const l2 = [{ x: 0, y: 104 }, { x: 400, y: 104 }];
  const [p1, p2] = placeLabels([{ pts: l1, w: 80, h: 18 }, { pts: l2, w: 80, h: 18 }], [box]);
  const r = (p: P) => ({ x: p.x - 40, y: p.y - 9, w: 80, h: 18 });
  const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  assert.ok(!hit(r(p1), r(p2)), `labels apart: ${JSON.stringify([p1, p2])}`);
  assert.ok(!hit(r(p1), box) && !hit(r(p2), box), 'not on the box');
  assert.equal(p1.y, 100, 'on its line');
  assert.equal(p2.y, 104, 'moved along its line, not away from it');

  // On the longest segment that holds the label, in its middle; a vertical segment keeps the text horizontal
  const z3 = [{ x: 0, y: 0 }, { x: 0, y: 40 }, { x: 100, y: 40 }, { x: 100, y: 200 }];
  assert.deepEqual(placeLabels([{ pts: z3, w: 80, h: 19 }], []), [{ x: 100, y: 115 }]);
  // The longest segment is too short for a wide label on a horizontal segment, a shorter vertical one holds it
  // (away from the route's start by the end distance)
  const at = (pts: P[]) => pts.map((p) => ({ x: p.x + 200, y: p.y + 200 }));
  const wide = at([{ x: 0, y: 0 }, { x: 0, y: 60 }, { x: 90, y: 60 }, { x: 90, y: 100 }]);
  assert.deepEqual(placeLabels([{ pts: wide, w: 120, h: 19 }], []), [{ x: 200, y: 235 }]);
  // No segment holds it: the middle of the longest
  const short = at([{ x: 0, y: 0 }, { x: 0, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 30 }]);
  assert.deepEqual(placeLabels([{ pts: short, w: 120, h: 19 }], []), [{ x: 230, y: 220 }]);
  // Clear of the arrowhead: a short end segment after the longest one still counts towards the distance from the end
  const [end] = placeLabels([{ pts: at([{ x: 0, y: 0 }, { x: 0, y: 40 }, { x: 4, y: 40 }, { x: 4, y: 42 }]), w: 30, h: 19 }], [{ x: 180, y: 200, w: 40, h: 12 }]);
  assert.ok(end.x === 200 && end.y - 9.5 >= 212 && end.y + 9.5 <= 246 - 10 + 0.01, JSON.stringify(end));
  // Without a canvas: estimated width, padding 4 px each side, lines of 11.5 × 1.3 px and 2 px padding top and bottom
  assert.deepEqual(labelSize('ok'), { w: 21, h: 19, lines: ['ok'] });
  assert.equal(labelSize('x'.repeat(60)).h, 34);   // two lines, cut inside the word

  // Other lines, group borders and titles are obstacles too: the label moves along its own line, which is no obstacle
  const own = [{ x: 0, y: 100 }, { x: 400, y: 100 }];
  const foreign = [{ x: 200, y: 0 }, { x: 200, y: 300 }];
  assert.deepEqual(placeLabels([{ pts: own, w: 80, h: 18, line: 0 }], [], [own]), [{ x: 200, y: 100 }]);
  const [p3] = placeLabels([{ pts: own, w: 80, h: 18, line: 1 }], [], [foreign, own]);
  assert.equal(p3.y, 100, 'stays on its own line');
  assert.ok(Math.abs(p3.x - 200) > 40, `off the crossing line: ${JSON.stringify(p3)}`);
  const border = [{ x: 150, y: 50 }, { x: 250, y: 50 }, { x: 250, y: 150 }, { x: 150, y: 150 }, { x: 150, y: 50 }];
  const title: Rect = { x: 270, y: 92, w: 60, h: 16 };
  const [p4] = placeLabels([{ pts: own, w: 80, h: 18, line: 0 }], [title], [own, border]);
  assert.ok(p4.y === 100 && !hit(r(p4), title) && Math.abs(p4.x - 150) >= 40 && Math.abs(p4.x - 250) >= 40, `off group border and title: ${JSON.stringify(p4)}`);
  // No free spot (crossed everywhere): the smallest overlap wins, still on its own line
  const comb = Array.from({ length: 9 }, (_, i) => [{ x: 40 + i * 40, y: 0 }, { x: 40 + i * 40, y: 200 }]);
  const [p5] = placeLabels([{ pts: own, w: 80, h: 18, line: 0 }], [{ x: 0, y: 60, w: 60, h: 80 }], [own, ...comb]);
  assert.ok(p5.y === 100 && p5.x > 60, `on its line, off the box, crossing lines instead: ${JSON.stringify(p5)}`);
}

// Label lines: measured, not counted; as even as possible within the width; bracket groups, number and unit and a
// lone mark or slash stay with their neighbour; a word wider than a line is cut
{
  const { wrapLabel, labelSize, LABEL_MAX } = await import('../src/plugins/graph/route');
  const measure = (s: string) => [...s].reduce((w, c) => w + (/[il ]/.test(c) ? 3 : /[WM]/.test(c) ? 10 : 6), 0);
  const fits = (lines: string[], max: number) => lines.every((l) => measure(l) <= max);
  assert.ok(labelSize('illil', measure).w < labelSize('WMWM', measure).w, 'narrow letters take less room than wide ones');

  const even = wrapLabel('one two three four five six seven', measure, 120);
  assert.deepEqual(even, ['one two three four', 'five six seven']);
  const widths = even.map(measure);
  assert.ok(Math.max(...widths) - Math.min(...widths) < 30, `balanced: ${widths}`);

  const money = wrapLabel('Betrag über 5.000 € [Freigabe nötig]', measure, 110);
  assert.ok(fits(money, 110), JSON.stringify(money));
  assert.ok(money.some((l) => l.includes('5.000 €')) && money.some((l) => l.includes('[Freigabe nötig]')), JSON.stringify(money));
  const wait = wrapLabel('wartet 30 s (Timeout)', measure, 60);
  assert.ok(wait.some((l) => l.includes('30 s')) && wait.some((l) => l.includes('(Timeout)')), JSON.stringify(wait));
  const guard = wrapLabel('[Betrag geprüft] / Freigabe anfordern', measure, 120);
  assert.ok(guard.every((l) => !l.startsWith('/')), JSON.stringify(guard));
  assert.deepEqual(wrapLabel('a b · c d', measure, 30), ['a b ·', 'c d']);

  const long = wrapLabel('Donaudampfschifffahrtsgesellschaftskapitänsmütze', measure, 100);
  assert.ok(long.length > 1 && fits(long, 100) && long.join('') === 'Donaudampfschifffahrtsgesellschaftskapitänsmütze', JSON.stringify(long));
  const size = labelSize('x '.repeat(80), measure);
  assert.ok(size.w <= LABEL_MAX && size.lines.length > 1, JSON.stringify(size));
}

// Transition labels: event, [guard] and / action are parts of their own, each measured in its own font; a short label
// stays on one line, a long part wraps on its own. Top to bottom a label stands beside its line, right of it.
{
  const { transitionRuns, transitionSize, placeLabels, LABEL_MAX } = await import('../src/plugins/graph/route');
  assert.deepEqual(transitionRuns('paid [amount ok] / send mail'), [{ part: 'event', text: 'paid' }, { part: 'guard', text: '[amount ok]' }, { part: 'action', text: '/ send mail' }]);
  assert.deepEqual(transitionRuns('[packed] / mail').map((r) => r.part), ['guard', 'action']);
  assert.deepEqual(transitionRuns('after 14 days'), [{ part: 'event', text: 'after 14 days' }]);
  const m = (k: number) => (s: string) => s.length * k;
  const one = transitionSize('a [bb] / c', { event: m(5), guard: m(7), action: m(6) });
  assert.deepEqual([one.w, one.runs.length], [5 + 4 * 7 + 3 * 6 + 2 * 5 + 8, 1]);
  const long = transitionSize(`go [${'x '.repeat(30)}] / done`, { event: m(5), guard: m(7), action: m(6) });
  assert.ok(long.w <= LABEL_MAX && long.runs.length > 2 && long.runs[0][0].text === 'go', JSON.stringify(long.runs));
  const down = [{ x: 100, y: 0 }, { x: 100, y: 100 }];
  const [p] = placeLabels([{ pts: down, w: 60, h: 19 }], [], [], true);
  assert.ok(p.x - 30 > 100 && p.y > 10 && p.y < 90, `right of the line: ${JSON.stringify(p)}`);
}

// Self-loops: the loop and its label stay inside the box and the room reserved beside it, so a neighbour
// that the layout keeps out of that room is not crossed; a second loop on the same box reaches further out
{
  const { selfLoop, loopArea, labelSize } = await import('../src/plugins/graph/route');
  const box: Rect = { x: 100, y: 100, w: 120, h: 48 };
  const inside = (p: P, a: Rect) => p.x >= a.x - 0.01 && p.x <= a.x + a.w + 0.01 && p.y >= a.y - 0.01 && p.y <= a.y + a.h + 0.01;
  for (const dir of ['DOWN', 'RIGHT'] as const) {
    const labels = [labelSize('Notiz ergänzen'), { w: 0, h: 0 }];
    const area = loopArea(box, dir, labels);
    const all: Rect = { x: Math.min(box.x, area.x), y: Math.min(box.y, area.y), w: 0, h: 0 };
    all.w = Math.max(box.x + box.w, area.x + area.w) - all.x;
    all.h = Math.max(box.y + box.h, area.y + area.h) - all.y;
    labels.forEach((l, k) => {
      const loop = selfLoop(box, dir, k, l.w, l.h);
      assert.equal(loop.pts.length, 4, dir);
      assert.ok(loop.pts.every((p) => inside(p, all)), `${dir} loop ${k} inside the reserved room: ${JSON.stringify(loop.pts)}`);
      // starts and ends on the border of the box, on the side the main direction leaves free
      for (const p of [loop.pts[0], loop.pts[3]]) assert.equal(dir === 'DOWN' ? p.x : p.y, dir === 'DOWN' ? box.x + box.w : box.y);
      if (l.w) for (const c of [[-1, -1], [1, 1]]) assert.ok(inside({ x: loop.label.x + c[0] * l.w / 2, y: loop.label.y + c[1] * l.h / 2 }, all), `${dir} label inside`);
    });
    const [l0, l1] = [selfLoop(box, dir, 0, 0, 0).pts[1], selfLoop(box, dir, 1, 0, 0).pts[1]];
    assert.ok(dir === 'DOWN' ? l1.x > l0.x : l1.y < l0.y, `${dir} second loop further out`);
    // a neighbour right next to the reserved room (DOWN: to the right, RIGHT: above) is not crossed
    const next: Rect = dir === 'DOWN' ? { x: area.x + area.w + 1, y: box.y, w: 100, h: box.h } : { x: box.x, y: area.y - box.h - 1, w: box.w, h: box.h };
    const pts = selfLoop(box, dir, 0, labels[0].w, labels[0].h).pts;
    assert.ok(pts.slice(0, -1).every((p, i) => !segmentHits(p, pts[i + 1], next, 0)), `${dir} neighbour not crossed`);
  }
}

// Back edges: the target lies entirely before the source in the main direction
{
  const top: Rect = { x: 0, y: 0, w: 100, h: 40 }, below: Rect = { x: 200, y: 90, w: 100, h: 40 }, beside: Rect = { x: 200, y: 10, w: 100, h: 30 };
  assert.ok(isBackEdge(below, top, 'DOWN'), 'DOWN: upwards is back');
  assert.ok(!isBackEdge(top, below, 'DOWN'), 'DOWN: downwards is forward');
  assert.ok(!isBackEdge(beside, top, 'DOWN'), 'DOWN: same layer is not back');
  assert.ok(isBackEdge(beside, top, 'RIGHT'), 'RIGHT: leftwards is back');
  assert.ok(!isBackEdge(top, beside, 'RIGHT'), 'RIGHT: rightwards is forward');
  assert.ok(!isBackEdge(below, { x: 150, y: 0, w: 100, h: 40 }, 'RIGHT'), 'RIGHT: overlapping in x is not back');
}

// Lines of different edges on the same corridor are moved apart by SEP; the ends stay on their box side,
// lines that do not lie on top of each other and forks out of one box stay as they are
{
  const { separateRoutes, SEP } = await import('../src/plugins/graph/route');
  const boxes = new Map<string, Rect>([['A', { x: 0, y: 0, w: 100, h: 40 }], ['B', { x: 0, y: 200, w: 100, h: 40 }],
    ['C', { x: 300, y: 0, w: 100, h: 40 }], ['D', { x: 300, y: 200, w: 100, h: 40 }]]);
  // A → D and C → B both run along y = 120 between x = 50 and x = 350
  const ad = [{ x: 50, y: 40 }, { x: 50, y: 120 }, { x: 350, y: 120 }, { x: 350, y: 200 }];
  const cb = [{ x: 350, y: 40 }, { x: 350, y: 120 }, { x: 50, y: 120 }, { x: 50, y: 200 }];
  const edges = [{ from: 'A', to: 'D', pts: ad }, { from: 'C', to: 'B', pts: cb }];
  separateRoutes(edges, boxes);
  assert.deepEqual(edges[0].pts, ad, 'the first edge stays');
  const [p0, p1, p2, p3] = edges[1].pts;
  assert.equal(Math.abs(p1.y - 120), SEP, `corridor moved apart: ${JSON.stringify(edges[1].pts)}`);
  assert.ok(p0.y === 40 && p3.y === 200, 'ends stay on the box border');
  assert.ok(p0.x === 350 && p3.x === 50 && p1.x === p0.x && p1.y === p2.y && p2.x === p3.x, 'still orthogonal');

  // A box just below the corridor: the line moves up instead of into the box
  boxes.set('E', { x: 150, y: 126, w: 100, h: 30 });
  const ad2 = ad.map((p) => ({ ...p })), cb2 = cb.map((p) => ({ ...p }));
  const withBox = [{ from: 'A', to: 'D', pts: ad2 }, { from: 'C', to: 'B', pts: cb2 }];
  separateRoutes(withBox, boxes);
  assert.equal(withBox[1].pts[1].y, 120 - SEP, JSON.stringify(withBox[1].pts));
  boxes.delete('E');

  // Two edges between the same boxes with the same route: the second one is moved as a whole
  const same = [{ from: 'A', to: 'B', pts: [{ x: 50, y: 40 }, { x: 50, y: 200 }] }, { from: 'A', to: 'B', pts: [{ x: 50, y: 40 }, { x: 50, y: 200 }] }];
  separateRoutes(same, boxes);
  assert.deepEqual(same[1].pts, [{ x: 50 + SEP, y: 40 }, { x: 50 + SEP, y: 200 }]);

  // Not moved: parallel lines further apart, a short shared piece, and a fork out of the same box
  const keep = [
    { from: 'A', to: 'B', pts: [{ x: 40, y: 40 }, { x: 40, y: 200 }] }, { from: 'C', to: 'D', pts: [{ x: 50, y: 40 }, { x: 50, y: 200 }] },
    { from: 'A', to: 'C', pts: [{ x: 100, y: 20 }, { x: 300, y: 20 }] }, { from: 'B', to: 'D', pts: [{ x: 290, y: 20 }, { x: 300, y: 20 }] },
    { from: 'A', to: 'D', pts: [{ x: 60, y: 40 }, { x: 60, y: 100 }, { x: 350, y: 100 }, { x: 350, y: 200 }] },
    { from: 'A', to: 'B', pts: [{ x: 60, y: 40 }, { x: 60, y: 100 }, { x: 70, y: 100 }, { x: 70, y: 200 }] },
  ];
  const before = JSON.stringify(keep);
  separateRoutes(keep, boxes);
  assert.equal(JSON.stringify(keep), before);

  // An end never slides past the corner of a small box: then the line stays
  const small = new Map<string, Rect>([['A', { x: 0, y: 0, w: 30, h: 30 }], ['B', { x: 0, y: 100, w: 30, h: 30 }]]);
  const tight = [{ from: 'A', to: 'B', pts: [{ x: 15, y: 30 }, { x: 15, y: 100 }] }, { from: 'B', to: 'A', pts: [{ x: 15, y: 100 }, { x: 15, y: 30 }] }];
  separateRoutes(tight, small);
  assert.deepEqual(tight[1].pts, [{ x: 15, y: 100 }, { x: 15, y: 30 }]);
  console.log('separateRoutes: ok');
}

{
  // Crossings: the shorter route is drawn later and gets a halo where it crosses the longer one
  const long = [{ x: 0, y: 50 }, { x: 300, y: 50 }];
  const short = [{ x: 100, y: 0 }, { x: 100, y: 100 }];
  const { order, over } = layerRoutes([short, long]);
  assert.deepEqual(order, [1, 0]);
  assert.deepEqual(over, [[{ x: 100, y: 50, along: 'y' }], []]);
  // Fork, T-junction and a line ending on another one: no crossing
  const trunk = [{ x: 0, y: 50 }, { x: 200, y: 50 }, { x: 200, y: 300 }];
  const branch = [{ x: 0, y: 50 }, { x: 100, y: 50 }, { x: 100, y: 120 }];
  const ends = [{ x: 150, y: 0 }, { x: 150, y: 50 }];
  assert.deepEqual(layerRoutes([trunk, branch, ends]).over, [[], [], []]);
  // A route with a bend crossing a straight one: one crossing on the later (shorter) route
  const bent = [{ x: 20, y: 0 }, { x: 20, y: 80 }, { x: 140, y: 80 }];
  assert.deepEqual(layerRoutes([bent, [{ x: 60, y: 10 }, { x: 60, y: 300 }]]).over, [[{ x: 60, y: 80, along: 'x' }], []]);
  console.log('layerRoutes: ok');
}
