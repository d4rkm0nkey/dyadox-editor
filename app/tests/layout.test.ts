// ELK layered layout with the options of draw.ts: cycles are broken in the order of the text,
// so the first element stays in front.
import assert from 'node:assert/strict';
import ELK from 'elkjs';
import { parseGraph } from '../src/plugins/graph/model';
import { elkLayoutOptions, layerConstraint } from '../src/plugins/graph/draw';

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

console.log('layout tests passed');
