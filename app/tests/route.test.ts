// Edge routes around boxes (plugins/graph/route.ts). Sizes from the system context example.
import assert from 'node:assert/strict';
import { orthoRoute, segmentHits, labelPoint, bends, isBackEdge, type Rect, type P } from '../src/plugins/graph/route';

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
const lp = labelPoint(z, 110, 18, others(webShop, payment));
assert.ok(!others(webShop, payment).some((o) => lp.x + 55 > o.x && lp.x - 55 < o.x + o.w && lp.y + 9 > o.y && lp.y - 9 < o.y + o.h), JSON.stringify(lp));

// Fast enough for dragging (recomputed every frame)
const t0 = performance.now();
for (let i = 0; i < 50; i++) orthoRoute(webShop, payment, others(webShop, payment));
assert.ok((performance.now() - t0) / 50 < 5, 'under 5 ms per edge');

console.log('route: ok', JSON.stringify(z));

// Place labels together: two lines running in parallel at the same height do not get
// the same spot; no label ends up on a box
{
  const { placeLabels, labelSize } = await import('../src/plugins/graph/route');
  const box: Rect = { x: 180, y: 80, w: 60, h: 40 };
  const l1 = [{ x: 0, y: 100 }, { x: 400, y: 100 }];
  const l2 = [{ x: 0, y: 104 }, { x: 400, y: 104 }];
  const [p1, p2] = placeLabels([{ pts: l1, w: 80, h: 18 }, { pts: l2, w: 80, h: 18, preferred: { x: 200, y: 104 } }], [box]);
  const r = (p: P) => ({ x: p.x - 40, y: p.y - 9, w: 80, h: 18 });
  const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  assert.ok(!hit(r(p1), r(p2)), `labels apart: ${JSON.stringify([p1, p2])}`);
  assert.ok(!hit(r(p1), box) && !hit(r(p2), box), 'not on the box');
  assert.deepEqual(labelSize('ok'), { w: 24.4, h: 19 });
  assert.equal(labelSize('x'.repeat(60)).h, 49);   // three lines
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
