// Swimlanes: position of steps and lanes (plugins/graph/lanes.ts), labels off lane borders (route.ts) and moving to another lane (edit.ts).
import assert from 'node:assert/strict';
import { layoutLanes, laneAt, LANE_HEAD } from '../src/plugins/graph/lanes';
import { placeLabels } from '../src/plugins/graph/route';
import { parseGraph } from '../src/plugins/graph/model';
import * as G from '../src/plugins/graph/edit';

const box = (id: string, lane: string, flow: number) => ({ id, w: 100, h: 40, lane, flow });

// Lanes stacked in text order, equally long, steps inside their lane
{
  const { rects, lanes } = layoutLanes([box('a', 'Customer', 0), box('b', 'Service', 150), box('c', 'Customer', 300)], ['Customer', 'Service'], 'lr');
  const k = lanes.get('Customer')!, s = lanes.get('Service')!;
  assert.equal(k.y, 0);
  assert.equal(s.y, k.y + k.h);
  assert.equal(k.w, s.w);
  for (const [id, lane] of [['a', k], ['c', k], ['b', s]] as const) {
    const r = rects.get(id)!;
    assert.ok(r.y >= lane.y && r.y + r.h <= lane.y + lane.h, `${id} lies in its lane`);
    assert.ok(r.x >= LANE_HEAD.lr, `${id} right of the label`);
  }
  // flow order is kept
  assert.ok(rects.get('a')!.x < rects.get('b')!.x && rects.get('b')!.x < rects.get('c')!.x);
  assert.equal(laneAt(lanes, 500, s.y + 5, 'lr'), 'Service');
  assert.equal(laneAt(lanes, 500, k.y + k.h + s.h + 50, 'lr'), undefined);
}

// Two steps at the same time in one lane: second track, lane gets taller, nothing overlaps
{
  const one = layoutLanes([box('a', 'X', 0)], ['X'], 'lr').lanes.get('X')!;
  const { rects, lanes } = layoutLanes([box('a', 'X', 0), box('b', 'X', 20)], ['X'], 'lr');
  const a = rects.get('a')!, b = rects.get('b')!;
  assert.ok(a.y + a.h <= b.y || b.y + b.h <= a.y, 'tracks do not overlap');
  assert.ok(lanes.get('X')!.h > one.h);
}

// Lane thickness fits the content and lanes with as many tracks are equal: a taller box makes its peers as tall,
// a lane with a second track stays taller, but not more than its tracks need
{
  const tall = { ...box('t', 'B', 0), h: 60 };
  const { lanes } = layoutLanes([box('a', 'A', 0), tall, box('c', 'C', 0), box('d', 'C', 20)], ['A', 'B', 'C'], 'lr');
  const [a, b, c] = ['A', 'B', 'C'].map((l) => lanes.get(l)!.h);
  assert.equal(a, b);
  assert.equal(b, 60 + 44, 'one track: box plus padding');
  assert.equal(c, 40 + 18 + 40 + 44, 'two tracks: boxes, gap and padding');
}

// A label on a line close beside a lane border moves off center rather than onto the border; its line still runs through it
{
  const lane = { x: 0, y: 0, w: 160, h: 300 };
  const outline = [{ x: 0, y: 0 }, { x: 160, y: 0 }, { x: 160, y: 300 }, { x: 0, y: 300 }, { x: 0, y: 0 }];
  const line = [{ x: 50, y: 40 }, { x: 50, y: 260 }];
  const [p] = placeLabels([{ pts: line, w: 120, h: 19, line: 0 }], [], [line, outline]);
  assert.ok(p.x - 60 > lane.x && p.x + 60 < lane.x + lane.w, `inside the lane: ${JSON.stringify(p)}`);
  assert.ok(p.x - 60 < 50 && p.x + 60 > 50, 'on its line');
}

// Flow downwards: lanes side by side, header on top
{
  const { rects, lanes } = layoutLanes([box('a', 'L', 0), box('b', 'R', 80)], ['L', 'R'], 'tb');
  const l = lanes.get('L')!, r = lanes.get('R')!;
  assert.equal(r.x, l.x + l.w);
  assert.equal(l.h, r.h);
  assert.ok(rects.get('a')!.y >= LANE_HEAD.tb);
  assert.ok(rects.get('b')!.x >= r.x);
  assert.equal(laneAt(lanes, r.x + 3, 9999, 'tb'), 'R');
}

// Elements without a lane end up in a lane of their own ('') at the end
{
  const { lanes } = layoutLanes([box('a', 'K', 0), box('z', '', 100)], ['K'], 'lr');
  assert.deepEqual([...lanes.keys()], ['K', '']);
}

// The declaration determines the group, even if a connection names the element before
const d = { arrows: ['->', '-->'] };
{
  const m = parseGraph('A:\n  x -> y\nB:\n  y\n', d);
  assert.equal(m.nodes.get('x')!.group, 'A');
  assert.equal(m.nodes.get('y')!.group, 'B');
}

// Moving: the declaration moves with kind and description, connections stay
{
  const raw = 'Customer:\n  Ordered [start]\n  Paid: by card\nService:\n  Check\nOrdered -> Check\n';
  const out = G.moveToGroup(raw, d, 'Paid', 'Service');
  assert.equal(out, 'Customer:\n  Ordered [start]\nService:\n  Check\n  Paid: by card\nOrdered -> Check\n');
  const m = parseGraph(out, d);
  assert.equal(m.nodes.get('Paid')!.group, 'Service');
  assert.equal(m.nodes.get('Paid')!.desc, 'by card');
  // Element only from a connection: gets a declaration in the target lane
  const out2 = G.moveToGroup('Customer:\n  a -> b\nService:\n  c\n', d, 'b', 'Service');
  assert.equal(parseGraph(out2, d).nodes.get('b')!.group, 'Service');
  assert.equal(parseGraph(out2, d).edges.length, 1);
  // same lane or unknown lane: change nothing
  assert.equal(G.moveToGroup(raw, d, 'Ordered', 'Customer'), raw);
  assert.equal(G.moveToGroup(raw, d, 'Ordered', 'DoesNotExist'), raw);
}

console.log('lanes tests passed');
