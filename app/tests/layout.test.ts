// ELK layered layout with the options of draw.ts: cycles are broken in the order of the text,
// so the first element stays in front.
import assert from 'node:assert/strict';
import ELK from 'elkjs';
import { parseGraph } from '../src/plugins/graph/model';
import { GROUP, PER_GRAPH, DOWN_LAYERS, groupMinWidth, elkLayout, elkLayoutOptions, layerConstraint, WRAP_WIDTH } from '../src/plugins/graph/draw';

const elk = new ELK();

const RANKS: Record<string, 'first' | 'last'> = { start: 'first', ende: 'last' };

/** Position of each element along the flow (left to right). Kinds [start] and [ende] have a rank as in the flow type. */
async function flowX(src: string): Promise<Record<string, number>> {
  const m = parseGraph(src, { arrows: ['->', '-->'] });
  const laid = await elk.layout({
    id: 'root',
    layoutOptions: elkLayoutOptions(undefined, 'RIGHT'),
    children: [...m.nodes.values()].map((n) => {
      const layer = layerConstraint(m, n.id, n.tags.map((t) => RANKS[t]).find(Boolean));
      return { id: n.id, width: 100, height: 40, layoutOptions: layer ? { 'elk.layered.layering.layerConstraint': layer } : {} };
    }),
    edges: m.edges.map((e, i) => ({ id: `e${i}`, sources: [e.from], targets: [e.to] })),
  });
  return Object.fromEntries((laid.children ?? []).map((c) => [c.id, c.x!]));
}

// A loop back to the start: A stays first
{
  const x = await flowX('A -> B\nB -> C\nC -> A');
  assert.ok(x.A < x.B && x.B < x.C, JSON.stringify(x));
}

// The flow from the handbook: start in front, the error case after the check
{
  const x = await flowX(`Eingang [start] -> Prüfung
Prüfung [frage] -> Versand: ok
Prüfung -> Klärung [fehler]: unklar
Klärung --> Prüfung: nach Rückfrage
Versand -> Fertig [ende]`);
  for (const id of ['Prüfung', 'Versand', 'Klärung', 'Fertig']) assert.ok(x.Eingang < x[id], `${id}: ${JSON.stringify(x)}`);
  assert.ok(x.Prüfung < x.Klärung, JSON.stringify(x));
}

// A loop back behind a branch: only the loop runs backwards, the chain stays in the order of the text
{
  const x = await flowX(`Step 1 -> Step 2
Step 2 -> Step 3
Step 3 -> Step 4
Step 4 -> Step 5
Step 3 -> Side
Side -> Step 5
Step 5 --> Step 2: again`);
  for (let i = 1; i < 5; i++) assert.ok(x[`Step ${i}`] < x[`Step ${i + 1}`], `Step ${i}: ${JSON.stringify(x)}`);
  assert.ok(x['Step 3'] < x.Side && x.Side < x['Step 5'], JSON.stringify(x));
}

// The same inside a group: ELK breaks the cycles there with the group's own options (set as in draw.ts)
{
  const ids = ['S1', 'S2', 'S3', 'S4', 'S5', 'Side'];
  const edges = [['S1', 'S2'], ['S2', 'S3'], ['S3', 'S4'], ['S4', 'S5'], ['S3', 'Side'], ['Side', 'S5'], ['S5', 'S2']];
  const laid = await elk.layout({
    id: 'root', layoutOptions: elkLayoutOptions(undefined, 'RIGHT'),
    children: [{ id: 'g', layoutOptions: { ...PER_GRAPH }, children: ids.map((id) => ({ id, width: 100, height: 40 })) }],
    edges: edges.map(([a, b], i) => ({ id: `e${i}`, sources: [a], targets: [b] })),
  });
  const x = Object.fromEntries(laid.children![0].children!.map((c) => [c.id, c.x!]));
  for (let i = 1; i < 5; i++) assert.ok(x[`S${i}`] < x[`S${i + 1}`], `S${i}: ${JSON.stringify(x)}`);
}

// A group spaces its boxes like the whole diagram, along and across the flow, in both directions
for (const dir of ['RIGHT', 'DOWN'] as const) {
  const box = (id: string) => ({ id, width: 100, height: 40 });
  const edges = [['A', 'B'], ['A', 'C']].map(([a, b], i) => ({ id: `e${i}`, sources: [a], targets: [b] }));
  const gaps = (boxes: { id: string; x?: number; y?: number; width?: number; height?: number }[]) => {
    const at = Object.fromEntries(boxes.map((b) => [b.id, b]));
    const [along, across] = dir === 'RIGHT' ? (['x', 'y'] as const) : (['y', 'x'] as const);
    const size = (b: typeof boxes[number], k: 'x' | 'y') => k === 'x' ? b.width! : b.height!;
    const [p, q] = [at.B, at.C].sort((m, n) => m[across]! - n[across]!);
    return { along: at.B[along]! - at.A[along]! - size(at.A, along), across: q[across]! - p[across]! - size(p, across) };
  };
  const flat = await elk.layout({ id: 'root', layoutOptions: elkLayoutOptions(undefined, dir), children: ['A', 'B', 'C'].map(box), edges });
  const grouped = await elk.layout({
    id: 'root', layoutOptions: elkLayoutOptions(undefined, dir),
    children: [{ id: 'g', layoutOptions: { ...PER_GRAPH, ...dir === 'DOWN' ? DOWN_LAYERS : {} }, children: ['A', 'B', 'C'].map(box) }], edges,
  });
  assert.deepEqual(gaps(grouped.children![0].children!), gaps(flat.children!), dir);
}

// In a group the boxes keep the order of the text, also with edges across the group's border: a fan and boxes without edges
for (const dir of ['RIGHT', 'DOWN'] as const) {
  const box = (id: string) => ({ id, width: 100, height: 40 });
  const across = dir === 'RIGHT' ? 'y' : 'x';
  const order = async (ids: string[], edges: string[][], ...expected: string[]) => {
    const laid = await elk.layout({
      id: 'root', layoutOptions: elkLayoutOptions(undefined, dir),
      children: [box('Out'), { id: 'g', layoutOptions: { ...GROUP }, children: ids.map(box) }],
      edges: edges.map(([a, b], i) => ({ id: `e${i}`, sources: [a], targets: [b] })),
    });
    const at = Object.fromEntries(laid.children![1].children!.map((c) => [c.id, c[across]!]));
    assert.deepEqual([...expected].sort((a, b) => at[a] - at[b]), expected, `${dir}: ${JSON.stringify(at)}`);
  };
  await order(['A', 'Z', 'Y', 'X'], [['Out', 'A'], ['A', 'Z'], ['A', 'Y'], ['A', 'X']], 'Z', 'Y', 'X');
  await order(['U1', 'U2', 'U3', 'U4'], [['Out', 'U3']], 'U1', 'U2', 'U3', 'U4');
}

// A group is at least as wide as its title, and only wider: elkjs turns the minimum size of a group in a top-down layout
for (const dir of ['RIGHT', 'DOWN'] as const) {
  const laid = await elk.layout({
    id: 'root', layoutOptions: elkLayoutOptions(undefined, dir),
    children: [{ id: 'A', width: 100, height: 40 }, { id: 'g', layoutOptions: { ...GROUP, ...groupMinWidth(300, dir) }, children: [{ id: 'B', width: 100, height: 40 }] }],
    edges: [{ id: 'e', sources: ['A'], targets: ['B'] }],
  });
  const g = laid.children![1];
  assert.ok(g.width === 300 && g.height === 90, `${dir}: ${g.width} × ${g.height}`);
}

// Boxes of different widths do not count as positions: a wide box before a narrow one stays in front
{
  const laid = await elk.layout({
    id: 'root', layoutOptions: elkLayoutOptions(undefined, 'RIGHT'),
    children: [{ id: 'A', width: 300, height: 40 }, { id: 'B', width: 50, height: 40 }],
    edges: [{ id: 'e', sources: ['A'], targets: ['B'] }],
  });
  const [a, b] = laid.children!;
  assert.ok(a.x! < b.x!, JSON.stringify(laid.children));
}

// Without a cycle the arrows decide, not the order of the declarations
{
  const x = await flowX('C\nB\nA\nA -> B\nB -> C');
  assert.ok(x.A < x.B && x.B < x.C, JSON.stringify(x));
}

// rank: the start goes into the first layer and the end into the last, wherever the text names them
{
  const x = await flowX(`B -> C
C -> D
D -> B: again
C -> Fertig [ende]
D -> E
E -> F
Anfang [start] -> B`);
  for (const id of ['B', 'C', 'D', 'E', 'F']) {
    assert.ok(x.Anfang < x[id], `start before ${id}: ${JSON.stringify(x)}`);
    assert.ok(x.Fertig >= x[id], `end after ${id}: ${JSON.stringify(x)}`);
  }
}

// rank that cannot be met is left out: an arrow out of the end, an arrow into the start
{
  const m = parseGraph('S [start] -> A\nA -> E [ende]\nE -> A: reopen\nA -> S', { arrows: ['->'] });
  assert.equal(layerConstraint(m, 'E', 'last'), undefined);
  assert.equal(layerConstraint(m, 'S', 'first'), undefined);
  assert.equal(layerConstraint(parseGraph('E [ende] -> E\nA -> E', { arrows: ['->'] }), 'E', 'last'), 'LAST', 'a self-loop does not count');
  const x = await flowX('S [start] -> A\nA -> E [ende]\nE -> A: reopen');
  assert.ok(x.S < x.A && x.A < x.E, JSON.stringify(x));
}

/** Rows of a flow laid out by elkLayout (wrapping on): element ids per row, top to bottom, left to right. Groups as in draw.ts. */
async function rowsOf(src: string, boxWidth = 100): Promise<{ width: number; rows: string[][]; groups: { x: number; y: number }[] }> {
  const m = parseGraph(src, { arrows: ['->'] });
  type Box = { id: string; width?: number; height?: number; x?: number; y?: number; children?: Box[]; layoutOptions?: Record<string, string> };
  const children: Box[] = [], groups = new Map<string, Box>();
  for (const n of m.nodes.values()) {
    const g = n.group && (groups.get(n.group) ?? groups.set(n.group, { id: `g:${n.group}`, children: [], layoutOptions: { ...GROUP } }).get(n.group)!);
    if (g && !children.includes(g)) children.push(g);
    (g ? g.children! : children).push({ id: n.id, width: boxWidth, height: 40 });
  }
  const laid = await elkLayout(elk as never, {
    id: 'root',
    layoutOptions: elkLayoutOptions(undefined, 'RIGHT'),
    children,
    edges: m.edges.map((e, i) => ({ id: `e${i}`, sources: [e.from], targets: [e.to] })),
  } as never, true);
  const rows = new Map<number, { id: string; x: number }[]>(), frames: { x: number; y: number }[] = [];
  const walk = (b: Box, x: number, y: number) => {
    for (const c of b.children ?? []) {
      if (c.children) { frames.push({ x: x + c.x!, y: y + c.y! }); walk(c, x + c.x!, y + c.y!); }
      else rows.set(y + c.y!, [...rows.get(y + c.y!) ?? [], { id: c.id, x: x + c.x! }]);
    }
  };
  walk(laid as Box, 0, 0);
  return { groups: frames, width: laid.width!, rows: [...rows].sort((a, b) => a[0] - b[0]).map(([, r]) => r.sort((a, b) => a.x - b.x).map((n) => n.id)) };
}
const chain = (n: number) => Array.from({ length: n - 1 }, (_, i) => `S${i + 1} -> S${i + 2}`).join('\n');

// A long flow wraps into rows no wider than WRAP_WIDTH, in reading order: each row goes on where the last one ended
{
  const { width, rows } = await rowsOf(chain(40));
  assert.ok(width <= WRAP_WIDTH, `width ${width}`);
  assert.ok(rows.length > 2, `${rows.length} rows`);
  assert.deepEqual(rows.flat(), Array.from({ length: 40 }, (_, i) => `S${i + 1}`), JSON.stringify(rows));
}

// A short flow stays in one row
{
  const { rows } = await rowsOf(chain(6));
  assert.equal(rows.length, 1, JSON.stringify(rows));
}

// A row does not break where several lines run side by side: a branch across the whole flow keeps it in one row
{
  const { width, rows } = await rowsOf(`${chain(16)}\nS1 -> S16: shortcut`);
  assert.ok(width > WRAP_WIDTH && rows.some((r) => r.includes('S2') && r.includes('S15')), `${width}: ${JSON.stringify(rows)}`);
}

// A long flow in one group wraps inside the group
{
  const { width, rows } = await rowsOf(`Ablauf:\n${chain(30).replace(/^/gm, '  ')}`);
  assert.ok(width <= WRAP_WIDTH && rows.length > 2, `${width}: ${JSON.stringify(rows)}`);
  assert.deepEqual(rows.flat(), Array.from({ length: 30 }, (_, i) => `S${i + 1}`), JSON.stringify(rows));
}

// A flow through several groups (phases) puts the groups whole into rows, in order
{
  const phase = (p: number) => `Phase ${p + 1}:\n${Array.from({ length: 6 }, (_, i) => `  S${p * 7 + i + 1} -> S${p * 7 + i + 2}`).join('\n')}`;
  const { width, rows } = await rowsOf(`${[0, 1, 2, 3].map(phase).join('\n')}\n${[1, 2, 3].map((p) => `S${p * 7} -> S${p * 7 + 1}`).join('\n')}`);
  assert.ok(width <= WRAP_WIDTH && rows.length > 1, `${width}: ${JSON.stringify(rows)}`);
  assert.deepEqual(rows.flat(), Array.from({ length: 28 }, (_, i) => `S${i + 1}`), JSON.stringify(rows));
  for (let p = 0; p < 4; p++) assert.equal(rows.filter((r) => r.some((id) => +id.slice(1) > p * 7 && +id.slice(1) <= p * 7 + 7)).length, 1, `phase ${p + 1} in one row: ${JSON.stringify(rows)}`);
}

/** Phases (groups) of the given numbers of steps S1, S2, … in a row, each linked to the next */
const phases = (sizes: number[]) => {
  const first = sizes.map((_, p) => sizes.slice(0, p).reduce((a, b) => a + b, 0) + 1);
  const phase = (p: number) => `Phase ${p + 1}:\n${Array.from({ length: sizes[p] - 1 }, (_, i) => `  S${first[p] + i} -> S${first[p] + i + 1}`).join('\n')}`;
  return `${sizes.map((_, p) => phase(p)).join('\n')}\n${first.slice(1).map((f) => `S${f - 1} -> S${f}`).join('\n')}`;
};

// Phases of different length in rows start at the same left edge, not each in the middle of the column
{
  const { rows, groups } = await rowsOf(phases([5, 2, 4, 3]));
  assert.ok(rows.length > 1, JSON.stringify(rows));
  const lefts = [...new Set(groups.map((g) => g.y))].map((y) => Math.min(...groups.filter((g) => g.y === y).map((g) => g.x)));
  assert.ok(lefts.length > 1 && Math.max(...lefts) - Math.min(...lefts) <= 10, `left edges of the rows: ${lefts}`);
}

// A phase wider than WRAP_WIDTH on its own does not keep the whole flow in one row: the phases go whole into rows
{
  const { width, rows } = await rowsOf(phases([7, 3, 6, 4]), 140);
  // wider than WRAP_WIDTH (phase 1 alone), but far from the about 3800 px of one row
  assert.ok(rows.length > 1 && width > WRAP_WIDTH && width < 2 * WRAP_WIDTH, `${width}: ${JSON.stringify(rows)}`);
  assert.deepEqual(rows.flat(), Array.from({ length: 20 }, (_, i) => `S${i + 1}`), JSON.stringify(rows));
}

console.log('layout tests passed');
