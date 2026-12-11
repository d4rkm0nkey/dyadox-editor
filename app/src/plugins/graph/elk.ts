// ELK layout of a graph: the web worker, the options per arrangement and the layout call with wrapping.
import type { ELK as ElkApi, ElkNode as ElkGraph, ElkExtendedEdge } from 'elkjs';
import type { GraphModel } from './model';
import type { GraphLayout } from './spec';

// ELK (about 1.5 MB) computes in a web worker: it is loaded with the first diagram, not at startup, and
// does not block the UI while computing. One worker for all diagrams.
let elkP: Promise<ElkApi> | null = null;
export function elk(): Promise<ElkApi> {
  return (elkP ??= Promise.all([import('elkjs/lib/elk-api.js'), import('elkjs/lib/elk-worker.min.js?url')])
    .then(([api, url]) => new api.default({ workerUrl: url.default })));
}

/** ELK options per arrangement (without the shared ones). */
export function elkLayoutOptions(layout: GraphLayout | undefined, direction: 'DOWN' | 'RIGHT'): Record<string, string> {
  return {
    'elk.algorithm': 'layered',
    'elk.direction': direction,
    'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
    'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
    // Order in the code counts: what comes first goes to the top or left. ELK reads it per graph, but in a group
    // elkjs fails on it (0.9 and 0.10 with an edge across the group's border, 0.11 to 0.13 always), so groups keep it with GROUP.
    // Do not pack unconnected parts separately by size, keep them in one layout.
    'elk.separateConnectedComponents': 'false',
    'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    'elk.layered.considerModelOrder.components': 'MODEL_ORDER',
    ...PER_GRAPH,
    ...direction === 'DOWN' ? DOWN_LAYERS : {},
    'elk.edgeRouting': 'ORTHOGONAL',
  };
}

/** Options of the layered layout that ELK reads per graph, even with INCLUDE_CHILDREN: groups get them too. */
export const PER_GRAPH = {
  'elk.spacing.nodeNode': '40',
  'elk.layered.spacing.nodeNodeBetweenLayers': '45',
  'elk.spacing.edgeNode': '30',
  // Cycles: a depth-first search in the order of the text turns round the edge that leads back to an element already
  // on the path (GREEDY_MODEL_ORDER weighs in- and out-degrees and may turn round the edge into a branch instead).
  // INTERACTIVE does that once no edge runs backwards in the given positions: none are given, and the reference point
  // TOP_LEFT keeps different box widths from looking like positions.
  'elk.layered.cycleBreaking.strategy': 'INTERACTIVE',
  'elk.layered.interactiveReferencePoint': 'TOP_LEFT',
  'elk.layered.feedbackEdges': 'true',
};

/**
 * Top to bottom: layers closer than from left to right, a label (a layer of its own, see the edges in drawGraph) stands
 * right of its line instead of on it, so the layer is only as high as the label.
 */
export const DOWN_LAYERS = { 'elk.layered.spacing.nodeNodeBetweenLayers': '32', 'elk.layered.edgeLabels.sideSelection': 'ALWAYS_UP' };

/** Options of a group (compound node). Its boxes keep the order of the text in each layer: the hard form of considerModelOrder, which fails there. */
export const GROUP = {
  'elk.padding': '[top=34,left=16,bottom=16,right=16]',
  ...PER_GRAPH,
  'elk.layered.crossingMinimization.forceNodeModelOrder': 'true',
};

/** Options that keep a group at least `w` wide (for its title). elkjs applies a group's minimum size turned by 90° in a top-down layout. */
export const groupMinWidth = (w: number, direction: 'DOWN' | 'RIGHT') => ({
  'elk.nodeSize.constraints': 'MINIMUM_SIZE', 'elk.nodeSize.minimum': direction === 'DOWN' ? `(0, ${w})` : `(${w}, 0)`,
});


/**
 * Widest left-to-right flow that is laid out in one row: shrunk to MIN_FIT_SCALE it still fits a text column
 * of about 720 px. Wider flows are wrapped into rows no wider than this.
 */
export const WRAP_WIDTH = 1200;

/** Leaf boxes of a laid out graph by id, at absolute positions */
const boxes = (g: ElkGraph, at = new Map<string, ElkGraph>(), x = 0, y = 0): Map<string, ElkGraph> => {
  for (const c of g.children ?? []) {
    if (!c.children?.length) at.set(c.id, { ...c, x: x + c.x!, y: y + c.y! });
    boxes(c, at, x + c.x!, y + c.y!);
  }
  return at;
};

/**
 * Lays out with ELK. A layered flow (`wrap`) wider than WRAP_WIDTH is wrapped into rows. ELK picks the
 * number of rows from the aspect ratio: floor(sqrt(width / (ratio · height))) of the unwrapped layout. The rows
 * share their layers, so a row gets as wide as its widest boxes: with varied box widths more rows are needed than
 * width / WRAP_WIDTH, found in up to four tries.
 * A row only breaks where the flow is a single line: a break through branches leads several lines back across the
 * whole width (SINGLE_EDGE would ensure that, but fails in elkjs 0.9 on most graphs). Such a try is dropped and the
 * next one makes one row more; without a good try the flow stays in one row.
 */
export async function elkLayout(api: ElkApi, graph: ElkGraph, wrap: boolean): Promise<ElkGraph> {
  // elkjs without worker (Node) writes the result into its input
  const input = wrap ? structuredClone(graph) : graph;
  const laid = await api.layout(graph);
  const one = boxes(laid);
  // Wrapped is the innermost graph wider than WRAP_WIDTH if that is a single group that leaves at least half the
  // width to the boxes beside it. Otherwise the root, with its groups whole in the rows: several wide groups wrapped
  // each on its own would still stand side by side, and a group wider than WRAP_WIDTH makes its row wider.
  const wide: ElkGraph[] = [];
  const pick = (n: ElkGraph): boolean => {
    const inner = (n.children ?? []).filter(pick).length > 0, w = !!n.children?.length && n.width! > WRAP_WIDTH;
    if (w && !inner) wide.push(n);
    return w || inner;
  };
  if (wrap) pick(laid);
  const fits = (n: ElkGraph) => WRAP_WIDTH - laid.width! + n.width! >= WRAP_WIDTH / 2;
  const target = wide.length === 1 && fits(wide[0]) ? wide[0] : wide.length ? laid : undefined;
  const room = WRAP_WIDTH - laid.width! + (target?.width ?? 0);
  /** Gap a forward edge spans in the unwrapped layout */
  const gap = (e: ElkExtendedEdge) => {
    const a = one.get(e.sources[0]), b = one.get(e.targets[0]);
    return a && b && b.x! > a.x! ? [a.x! + a.width!, b.x!] : undefined;
  };
  const singleBreaks = (g: ElkGraph) => {
    const at = boxes(g);
    return (g.edges ?? []).every((e) => {
      const s = gap(e), a = at.get(e.sources[0]), b = at.get(e.targets[0]);
      if (!s || !a || !b || b.x! > a.x!) return true;
      // A wrapped edge leads back to the left once (not across a row of its own label) and no other forward edge passes its gap
      const sec = e.sections?.[0], pts = sec ? [sec.startPoint, ...sec.bendPoints ?? [], sec.endPoint] : [];
      return pts.filter((p, i) => i && p.x < pts[i - 1].x).length <= 1
        && laid.edges!.every((f) => { const t = f.id !== e.id && gap(f); return !t || t[1] <= s[0] || t[0] >= s[1]; });
    });
  };
  let best = laid, rows = target ? Math.ceil(target.width! / room) : 0;
  for (let i = 0; target && i < 4 && best.width! > WRAP_WIDTH; i++) {
    const set = (n: ElkGraph) => {
      if (n.id === target.id) n.layoutOptions = { ...n.layoutOptions, 'elk.layered.wrapping.strategy': 'MULTI_EDGE', 'elk.aspectRatio': String(target.width! / ((rows + 0.5) ** 2 * target.height!)) };
      // Groups in the rows start at the left edge of their column, not in its middle
      else if (n.children?.length && target.children!.some((c) => c.id === n.id)) n.layoutOptions = { ...n.layoutOptions, 'elk.alignment': 'LEFT' };
      n.children?.forEach(set);
    };
    const tried = structuredClone(input);
    set(tried);
    const next = await api.layout(tried);
    if (singleBreaks(next)) { best = next; rows = Math.max(rows + 1, Math.ceil(rows * next.width! / WRAP_WIDTH)); } else rows++;
  }
  return best;
}

/** ELK layer constraint for an element with `rank`, only where it can be met: no arrow into the first, none out of the last. */
export function layerConstraint(model: GraphModel, id: string, rank: 'first' | 'last' | 'side' | undefined): string | undefined {
  if (rank === 'first') return model.edges.some((e) => e.to === id && e.from !== id) ? undefined : 'FIRST';
  if (rank === 'last') return model.edges.some((e) => e.from === id && e.to !== id) ? undefined : 'LAST';
  return undefined;
}
