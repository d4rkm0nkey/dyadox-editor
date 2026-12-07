// ELK layered layout with the options of draw.ts: cycles are broken in the order of the text,
// so the first element stays in front.
import assert from 'node:assert/strict';
import ELK from 'elkjs';
import { parseGraph } from '../src/plugins/graph/model';
import { elkLayoutOptions } from '../src/plugins/graph/draw';

const elk = new ELK();

/** Position of each element along the flow (left to right). */
async function flowX(src: string): Promise<Record<string, number>> {
  const m = parseGraph(src, { arrows: ['->', '-->'] });
  const laid = await elk.layout({
    id: 'root',
    layoutOptions: elkLayoutOptions(undefined, 'RIGHT'),
    children: [...m.nodes.keys()].map((id) => ({ id, width: 100, height: 40 })),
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

console.log('layout tests passed');
