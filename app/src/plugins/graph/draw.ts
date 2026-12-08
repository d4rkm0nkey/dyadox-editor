// Draws a graph model: nodes as HTML, edges as SVG. Layout by ELK, pinned
// positions from layout.json take precedence. Optionally interactive (editor).
import type { ELK as ElkApi, ElkNode as ElkGraph, ElkExtendedEdge } from 'elkjs';
import type { GraphModel, GNode, GEdge } from './model';
import { nodePart } from './model';
import type { Positions } from '../../core/store';
import { orthoRoute, segmentHits, placeLabels, labelSize, transitionSize, selfLoop, loopArea, isBackEdge, separateRoutes, layerRoutes, LABEL_FONT, FONT, type Crossing, type Measure, type Run, type TransitionPart } from './route';
import { layoutLanes, laneAt } from './lanes';
import { buildTree, layoutTree, treeLink, MIND_LINE } from './tree';
import { splitStep, stepLead, STEP_CSS } from './steps';
import { snapToNeighbours } from '../../editors/snap';
import { t, translate, type MessageKey, type Params } from '../../core/i18n';
import { docLang } from '../../core/i18n/docLang';

// ELK (about 1.5 MB) computes in a web worker: it is loaded with the first diagram, not at startup, and
// does not block the UI while computing. One worker for all diagrams.
let elkP: Promise<ElkApi> | null = null;
function elk(): Promise<ElkApi> {
  return (elkP ??= Promise.all([import('elkjs/lib/elk-api.js'), import('elkjs/lib/elk-worker.min.js?url')])
    .then(([api, url]) => new api.default({ workerUrl: url.default })));
}

export interface GraphStyle {
  nodeClass(n: GNode): string;
  /** Fills the node. `body` is set when a <part> provides the content. */
  renderNode(n: GNode, el: HTMLElement, body: HTMLElement | null): void;
  edge(arrow: string): { dashed?: boolean; start?: Marker; end?: Marker };
  direction: 'DOWN' | 'RIGHT';
  /** Arrangement: layered (layers, default), tree (right-angled lines), radial (mind map: branches right and left of the root) */
  layout?: GraphLayout;
  /** Top-level groups as continuous lanes (swimlanes) */
  lanes?: boolean;
  /** Fixed look (attribute look): mono for print, sketch for a draft; clear or none is the default */
  look?: GraphLook;
  /** A number at the start of a connection label is a step and drawn as a circle (steps.ts) */
  numbered?: boolean;
  /** Connection labels are transitions "event [guard] / action", each part drawn in its own style */
  transitions?: boolean;
  /** `rank` of the element's kind: first or last layer, or beside its parent in a tree (spec.ts) */
  rank?(n: GNode): 'first' | 'last' | 'side' | undefined;
  /** `shape` of the element; one of NODE_SHAPES is drawn as SVG behind the text */
  shape?(n: GNode): string | undefined;
  /** `kind` of a group's tags, shown as a mark next to its title */
  groupKind?(tags: string[]): string | undefined;
  /** Member row at which an edge to `other` attaches (ERD: the foreign key), marked with data-row in the node */
  row?(n: GNode, other: GNode): number | undefined;
  /** Names for the legend below the drawing: arrows, and kinds whose boxes do not name them. Without it no legend. */
  legend?: { arrows: Record<string, string>; kinds: Record<string, string> };
}

/**
 * Outlines drawn behind the text: path for the node's size in px (so ends and waves keep their size on any box),
 * padding that keeps the text inside. Fill and line come from --n-fill and --n-line like the border of a box.
 */
const NODE_SHAPES: Record<string, { pad: string; path(w: number, h: number): string }> = {
  // pointed ends instead of a diamond: the text needs only 2 × 10 px more width, a diamond doubles the box
  hexagon: { pad: '10px 24px', path: (w, h) => { const t = Math.min(14, h / 2); return `M${t},.5H${w - t}L${w - .5},${h / 2}L${w - t},${h - .5}H${t}L.5,${h / 2}Z`; } },
  // the second part is the lower edge of the lid
  cylinder: { pad: '23px 15px 12px', path: (w, h) => { const a = `A${w / 2 - .5},7.5 0 0`; return `M.5,8${a} 1 ${w - .5},8V${h - 8}${a} 1 .5,${h - 8}ZM.5,8${a} 0 ${w - .5},8`; } },
  // lying cylinder, seen from the side: the right end shows its cap
  queue: { pad: '10px 30px 10px 22px', path: (w, h) => { const a = `A7.5,${h / 2 - .5} 0 0`; return `M8,.5H${w - 8}${a} 1 ${w - 8},${h - .5}H8${a} 1 8,.5ZM${w - 8},.5${a} 0 ${w - 8},${h - .5}`; } },
  // head above a body with round shoulders
  person: { pad: '33px 15px 10px', path: (w, h) => `M${w / 2 - 10},10.5a10,10 0 1 0 20,0a10,10 0 1 0 -20,0ZM12.5,22H${w - 12.5}A12,12 0 0 1 ${w - .5},34V${h - 6.5}`
    + `A6,6 0 0 1 ${w - 6.5},${h - .5}H6.5A6,6 0 0 1 .5,${h - 6.5}V34A12,12 0 0 1 12.5,22Z` },
  // a sheet with a wavy lower edge
  document: { pad: '10px 15px 17px', path: (w, h) => `M.5,.5H${w - .5}V${h - 6}C${w * 2 / 3},${h - 20} ${w / 3},${h + 8} .5,${h - 6}Z` },
};

import { GRAPH_LAYOUTS, type GraphLayout, type GraphLook, type Marker } from './spec';
export { GRAPH_LAYOUTS, type GraphLayout, type Marker };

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

export type Selection = { kind: 'node'; id: string } | { kind: 'edge'; line: number } | { kind: 'group'; id: string } | null;

export interface Interaction {
  selected: Selection;              // edge/group (for the panel)
  selectedNodes: string[];          // all selected nodes
  onSelect(sel: Selection): void;
  /** Select nodes; additive = add to / toggle in the selection */
  onSelectNodes(ids: string[], additive: boolean): void;
  onMove(moves: Record<string, { x: number; y: number }>): void;
  onConnect(from: string, to: string): void;
  /**
   * Preview in the HTML editor: drag, click, connect via the dot. No selection rectangle, no selection
   * of groups; a button "＋ Element".
   */
  moveOnly?: boolean;
  /**
   * Double-click on an empty area: new element. Position (top left corner) and group under the pointer.
   * `from`: dragged from this element's handle onto the empty area, the new element is connected to it.
   */
  onAddAt?(pos: { x: number; y: number }, group: string | undefined, from?: string): void;
  /** An end of the selected connection was dragged onto another element. */
  onReconnect?(line: number, end: 'from' | 'to', id: string): void;
  /** Swimlanes: elements were dragged into another lane (id → lane). */
  onLane?(moves: Record<string, string>): void;
  /** Double-click on an element: edit its name. */
  onEditNode?(id: string): void;
  /** Double-click on a connection or its label: edit the label. */
  onEditEdge?(line: number): void;
}

export interface DrawOptions {
  positions?: Positions;
  renderPart?(container: HTMLElement, html: string, offsetInRaw: number): void;
  interaction?: Interaction;
  /** Name of the figure for screen readers, e.g. the title of the diagram type ("C4 context"). */
  label?: string;
  /** Attributes of a link "[Name](target)" at an element or group (href, data-sd-link …). Without it, or while editing, the name is only marked. */
  link?(target: string): Record<string, string>;
}

/**
 * Makes the name of a linked element or group a link (drill-down). While editing it is a marked span,
 * so that a click selects instead of leaving the diagram. Without a title (own html), the whole box is the link.
 */
function linkName(host: HTMLElement, title: HTMLElement | null, target: string, name: string, opts: DrawOptions) {
  const live = !opts.interaction && opts.link;
  const a = document.createElement(live ? 'a' : 'span');
  a.className = 'sd-link';
  if (live) for (const [k, v] of Object.entries(opts.link!(target))) {
    if (k === 'class') a.classList.add(...v.split(/\s+/).filter(Boolean));
    else a.setAttribute(k, v);
  }
  if (!a.title) a.title = target;
  if (title) {
    a.append(...Array.from(title.childNodes));
    title.append(a);
    return;
  }
  a.classList.add('sd-node-link');
  a.setAttribute('aria-label', name);
  host.append(a);
}

interface Rect { x: number; y: number; w: number; h: number }

const PAD = 16;

const seqs = new WeakMap<object, number>();

/** Direct children with a class (`:scope >` does not work in shadow roots). */
/** Nearest scrollable ancestor, also across shadow boundaries. */
function scrollParent(el: Element): HTMLElement | null {
  let n: Node | null = el.parentNode;
  while (n) {
    if (n instanceof ShadowRoot) { n = n.host; continue; }
    if (n instanceof HTMLElement) {
      const o = getComputedStyle(n);
      if (/(auto|scroll)/.test(o.overflow + o.overflowX + o.overflowY)) return n;
    }
    n = n.parentNode;
  }
  return null;
}

/** Scale of a transformed ancestor (zoom in the editor or full screen): screen pixels per layout pixel. */
function scaleOf(el: HTMLElement): number {
  const w = el.getBoundingClientRect().width;
  return el.offsetWidth && w ? w / el.offsetWidth : 1;
}

let canvas: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
/** Text width in a CSS font, measured on a canvas and cached per font and text; undefined without a canvas. */
function measureIn(font: string): Measure | undefined {
  canvas ??= document.createElement('canvas').getContext('2d');
  const ctx = canvas;
  return ctx ? (s) => {
    const key = `${font}\n${s}`;
    let w = widths.get(key);
    if (w === undefined) { ctx.font = font; widths.set(key, w = ctx.measureText(s).width); }
    return w;
  } : undefined;
}

type LabelLayout = ReturnType<typeof labelSize> & { runs?: Run[][] };

function childrenWith(container: ParentNode, cls: string): Element[] {
  return Array.from(container.children).filter((c) => c.classList.contains(cls));
}

export async function drawGraph(container: HTMLElement | ShadowRoot, model: GraphModel, style: GraphStyle, opts: DrawOptions = {}) {
  const seq = (seqs.get(container) ?? 0) + 1;
  seqs.set(container, seq);
  childrenWith(container, 'sd-error').forEach((x) => x.remove());
  const lanesOn = !!style.lanes && (!style.layout || style.layout === 'layered');
  /** Top to bottom labels stand beside their line (lanes keep theirs on it: the lane sets the room) */
  const beside = style.direction === 'DOWN' && !lanesOn;
  const laneDir: 'lr' | 'tb' = style.direction === 'RIGHT' ? 'lr' : 'tb';
  /** Lane of an element: topmost group above it ('' = none) */
  const laneOf = (n: GNode) => {
    let g = n.group ? model.groups.get(n.group) : undefined;
    while (g?.parent && model.groups.has(g.parent)) g = model.groups.get(g.parent);
    return g?.id ?? '';
  };
  // Tree and mind map: laid out along the solid connections (tree.ts); in a mind map depth and main branch set the look
  const treeMode = style.layout === 'radial' ? 'both' : style.layout === 'list' ? 'list' : style.layout === 'tree' ? (style.direction === 'RIGHT' ? 'right' : 'down') : undefined;
  const tree = treeMode && buildTree([...model.nodes.keys()], model.edges.filter((e) => !style.edge(e.arrow).dashed));
  const mind = treeMode === 'both' ? tree : undefined;
  /** Does element `id` lie in `group`, directly or in a group inside it? */
  const inGroup = (id: string, group: string) => {
    for (let g = model.nodes.get(id)?.group; g; g = model.groups.get(g)?.parent) if (g === group) return true;
    return false;
  };
  /** Nesting depth of a group: 0 at the top */
  const depth = (id: string): number => { const g = model.groups.get(id); return g?.parent ? 1 + depth(g.parent) : 0; };
  const wrap = document.createElement('div');
  const look = style.look && style.look !== 'clear' ? ` sd-look-${style.look}` : '';
  wrap.className = 'sd-graph' + look + (mind ? ' sd-mind' : '') + (lanesOn ? ` sd-lanes sd-lanes-${laneDir}` : '') + (opts.interaction ? ' sd-graph-edit' : '') + (opts.interaction?.moveOnly ? ' sd-graph-move' : '');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('sd-graph-edges');
  const groupLayer = document.createElement('div');
  const nodeLayer = document.createElement('div');
  wrap.append(groupLayer, svg, nodeLayer);

  // Replace the old content only after measuring, so nothing flickers
  const old = childrenWith(container, 'sd-graph');
  wrap.style.visibility = 'hidden';
  wrap.style.position = old.length ? 'absolute' : 'relative';
  wrap.style.width = '4000px'; // enough room so nodes do not wrap while measuring
  // While the old drawing is shown, measure inside a clipping box without size: the 4000 px wide absolute wrap
  // would otherwise widen the page for the time of the layout, and scrollbars would flash on every redraw
  const holder = old.length ? document.createElement('div') : null;
  if (holder) {
    holder.style.cssText = 'position: relative; width: 0; height: 0; overflow: hidden;';
    holder.appendChild(wrap);
    container.appendChild(holder);
  } else container.appendChild(wrap);

  if (model.errors.length) {
    const e = document.createElement('div');
    e.className = 'sd-error';
    e.textContent = model.errors.map((x) => t('graph.drawErrorLine', { line: x.line + 1, message: x.message })).join('\n');
    container.appendChild(e);
  }

  // create nodes
  const nodeEls = new Map<string, HTMLElement>();
  for (const n of model.nodes.values()) {
    const el = document.createElement('div');
    el.className = `sd-node ${style.nodeClass(n)}`;
    el.dataset.id = n.id;
    const part = nodePart(model, n.id);
    let body: HTMLElement | null = null;
    if (part && opts.renderPart) {
      body = document.createElement('div');
      body.className = 'sd-node-part';
      const raw = model.lines.join('\n');
      opts.renderPart(body, raw.slice(part.tag.innerStart, part.tag.innerEnd), part.tag.innerStart);
    }
    style.renderNode(n, el, body);
    if (n.link) linkName(el, el.querySelector<HTMLElement>('.sd-title'), n.link, n.label, opts);
    const depth = mind?.depth.get(n.id), branch = mind?.branch.get(n.id);
    if (depth !== undefined) el.dataset.depth = String(Math.min(depth, 2));
    if (branch !== undefined) el.style.setProperty('--sd-branch', BRANCH(branch));
    // an element with children (folder in a file tree) can look different
    if (tree && tree.children.has(n.id)) el.classList.add('sd-parent');
    const shape = style.shape?.(n);
    if (shape && NODE_SHAPES[shape]) {
      el.dataset.shape = shape;
      el.style.padding = NODE_SHAPES[shape].pad;
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.classList.add('sd-shape');
      s.append(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
      el.prepend(s);
    }
    nodeLayer.appendChild(el);
    nodeEls.set(n.id, el);
  }
  const groupEls = new Map<string, HTMLElement>();
  for (const g of model.groups.values()) {
    const el = document.createElement('div');
    const lane = lanesOn && !g.parent;
    // external group: the model normalizes tags to the spec's canonical kind ('external'), older specs use 'extern'
    el.className = 'sd-group' + (g.tags.some((tag) => /^extern(al)?$/i.test(tag)) ? ' sd-ext' : '') + (lane ? ` sd-lane${groupEls.size % 2 ? ' sd-lane-alt' : ''}` : '') + (depth(g.id) % 2 ? ' sd-group-alt' : '');
    el.dataset.id = g.id;
    const lab = document.createElement('div');
    lab.className = 'sd-group-label';
    lab.textContent = g.id;
    if (g.link) linkName(lab, lab, g.link, g.id, opts);
    const kind = style.groupKind?.(g.tags);
    if (kind) lab.append(Object.assign(document.createElement('span'), { className: 'sd-group-kind', textContent: kind }));
    el.appendChild(lab);
    groupLayer.appendChild(el);
    groupEls.set(g.id, el);
  }

  // measure sizes (wait for images in parts and for the font of the labels: measured on a canvas, which does not load it)
  const labelText = (e: GEdge) => [e.label, ...e.tags.map((t) => `[${t}]`)].filter(Boolean).join(' ');
  const family = getComputedStyle(wrap).fontFamily, textFont = `${FONT.label.weight} ${LABEL_FONT}px ${family}`, stepFont = `600 ${LABEL_FONT}px ${family}`;
  const partFonts: Record<TransitionPart, string> = { event: textFont, guard: `${FONT.guard.weight} ${FONT.guard.size}px ${getComputedStyle(wrap).getPropertyValue('--doc-font-mono')}`, action: `italic ${textFont}` };
  await Promise.all([...Array.from(nodeLayer.querySelectorAll('img')).map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))),
    ...[textFont, stepFont, ...style.transitions ? [partFonts.guard, partFonts.action] : []].map((f) => document.fonts?.load(f, model.edges.map(labelText).join('')).catch(() => null))]);
  const measure = measureIn(textFont), measureStep = measureIn(stepFont);
  const layouts = new Map<string, LabelLayout>();
  /** Lines and size of an edge's label (with the step mark of steps.ts before the text). */
  const labelOf = (e: GEdge): LabelLayout => {
    const t = labelText(e);
    let l = layouts.get(t);
    if (!l && style.transitions && measure) {
      const m = (part: TransitionPart) => measureIn(partFonts[part])!;
      layouts.set(t, l = transitionSize(t, { event: m('event'), guard: m('guard'), action: m('action') }));
    }
    if (!l) {
      const s = style.numbered ? splitStep(t) : { text: t };
      const lead = s.step ? stepLead(s.step, s.text, measureStep) : 0;
      layouts.set(t, l = labelSize(s.text, measure, lead));
    }
    return l;
  };
  const size = new Map<string, { w: number; h: number }>();
  // Measure exactly (getBoundingClientRect has decimals; offsetWidth also rounds down, then the last
  // character wraps). A scaled ancestor (editor or fullscreen zoom) is factored out via the measuring area.
  const scale = scaleOf(wrap);
  for (const [id, el] of nodeEls) {
    const b = el.getBoundingClientRect();
    const w = b.width / scale, h = b.height / scale;
    // Nodes without text (e.g. start/end point in a state machine) keep their size from the CSS
    if (w && h && !el.textContent?.trim()) { size.set(id, { w: Math.ceil(w), h: Math.ceil(h) }); continue; }
    // +1 px reserve against rounding when the width is set later
    size.set(id, { w: Math.max(60, w ? Math.ceil(w) + 1 : 140), h: Math.max(32, h ? Math.ceil(h) : 60) });
  }
  // A group is at least as wide as its title with the mark of its kind on one line (12 px on either side)
  const titleW = new Map([...groupEls].map(([id, el]) => {
    const lab = el.firstElementChild as HTMLElement;
    lab.style.width = 'max-content';
    const w = Math.ceil(lab.getBoundingClientRect().width / scale) + 24;
    lab.style.width = '';
    return [id, w];
  }));

  // ELK layout (groups as compound nodes)
  type ElkNode = { id: string; width?: number; height?: number; x?: number; y?: number; children?: ElkNode[]; layoutOptions?: Record<string, string>; labels?: { text: string; width: number; height: number; layoutOptions?: Record<string, string> }[]; ports?: { id: string; x?: number; y?: number; layoutOptions?: Record<string, string> }[] };
  // Room for self-loops beside their box, reserved in the layout as an invisible label outside the box
  const loopLabels = new Map<string, { w: number; h: number }[]>();
  for (const e of model.edges) if (e.from === e.to && model.nodes.has(e.from)) {
    loopLabels.set(e.from, [...loopLabels.get(e.from) ?? [], labelText(e) ? labelOf(e) : { w: 0, h: 0 }]);
  }
  /** Reserved room of a box's self-loops at its current position. */
  const loopsOf = (id: string): Rect[] => {
    const r = rects.get(id), ls = loopLabels.get(id);
    return r && ls ? [loopArea(r, style.direction, ls)] : [];
  };
  const loopAreas = () => [...loopLabels.keys()].flatMap(loopsOf);
  const elkNodes = new Map<string, ElkNode>();
  const rootChildren: ElkNode[] = [];
  const gid = (id: string) => `g:${id}`;
  const nid = (id: string) => `n:${id}`;
  // Swimlanes: ELK arranges everything flat (without groups) along the flow, layoutLanes sets the lanes
  if (!lanesOn) for (const g of model.groups.values()) elkNodes.set(gid(g.id), { id: gid(g.id), children: [], layoutOptions: { ...GROUP, ...style.direction === 'DOWN' ? DOWN_LAYERS : {}, ...groupMinWidth(titleW.get(g.id)!, style.direction) } });
  // ELK follows the order of the children (model order): a group takes the place of its first element,
  // so the order matches the text
  const placed = new Set<string>();
  const attach = (node: ElkNode, group: string | undefined) => {
    const parent = group === undefined ? undefined : elkNodes.get(gid(group));
    if (!parent) { rootChildren.push(node); return; }
    if (!placed.has(group!)) { placed.add(group!); attach(parent, model.groups.get(group!)!.parent); }
    parent.children!.push(node);
  };
  const leaves = new Map<string, ElkNode>();
  for (const n of model.nodes.values()) {
    const s = size.get(n.id)!;
    const node: ElkNode = { id: nid(n.id), width: s.w, height: s.h, layoutOptions: {} };
    const ls = loopLabels.get(n.id), loop = ls && loopArea({ x: 0, y: 0, ...s }, style.direction, ls);
    if (loop) {
      node.labels = [{ text: '', width: loop.w, height: loop.h, layoutOptions: { 'elk.nodeLabels.placement': style.direction === 'RIGHT' ? 'OUTSIDE V_TOP H_CENTER' : 'OUTSIDE V_CENTER H_RIGHT' } }];
      // ELK keeps other boxes out of the label, but not lines passing by: they keep their distance from the box only
      node.layoutOptions!['elk.spacing.individual'] = `spacing.edgeNode:${Math.round((style.direction === 'RIGHT' ? loop.h : loop.w) + 10)}`;
    }
    const layer = layerConstraint(model, n.id, style.rank?.(n));
    if (layer) node.layoutOptions!['elk.layered.layering.layerConstraint'] = layer;
    leaves.set(n.id, node);
    attach(node, n.group);
  }
  // Edges at member rows (ERD: the foreign key): each end is a port at the height of its row, or in the middle without one;
  // right where the edge leaves, left where it enters
  if (style.row) for (const e of model.edges) if (e.from !== e.to && model.nodes.has(e.from) && model.nodes.has(e.to)) for (const end of ['from', 'to'] as const) {
    const id = e[end], row = style.row(model.nodes.get(id)!, model.nodes.get(end === 'from' ? e.to : e.from)!);
    const el = nodeEls.get(id)!, c = row === undefined ? null : el.querySelector(`[data-row="${row}"]`)?.getBoundingClientRect();
    const y = c ? (c.top + c.height / 2 - el.getBoundingClientRect().top) / scale : size.get(id)!.h / 2;
    const node = leaves.get(id)!;
    (node.ports ??= []).push({ id: `${end}:${e.line}`, x: end === 'from' ? size.get(id)!.w : 0, y, layoutOptions: { 'elk.port.side': end === 'from' ? 'EAST' : 'WEST' } });
    node.layoutOptions!['elk.portConstraints'] = 'FIXED_POS';
  }
  // Edges with the same arrow whose open triangle points at the same box (inheritance to one superclass) leave it at
  // one port: ELK routes them as one stem that forks
  const hub = (e: GEdge, end: 'from' | 'to') => ((end === 'from' ? style.edge(e.arrow).start : style.edge(e.arrow).end) === 'triangle-open' ? `${end}:${e.arrow}:${e[end]}` : undefined);
  for (const e of model.edges) for (const end of ['from', 'to'] as const) {
    const id = hub(e, end), node = leaves.get(e[end]);
    if (id && node && e.from !== e.to && !node.ports?.some((p) => p.id === id)) (node.ports ??= []).push({ id });
  }
  const endAt = (e: GEdge, end: 'from' | 'to') => hub(e, end) ?? (style.row ? `${end}:${e.line}` : nid(e[end]));
  for (const g of model.groups.values()) if (!placed.has(g.id) && elkNodes.has(gid(g.id))) { placed.add(g.id); attach(elkNodes.get(gid(g.id))!, g.parent); }
  if (!lanesOn) for (const g of model.groups.values()) {
    const node = elkNodes.get(gid(g.id))!;
    if (!node.children!.length) { node.width = 160; node.height = 60; delete node.children; }
  }
  // Self-loops are drawn by selfLoop (ELK's own are tiny, and the radial layout fails on them). An inline label
  // (an option of the label itself) gets room on its line: the edge runs straight through the label's layer. Top to
  // bottom the label gets room beside its line (DOWN_LAYERS).
  const elkEdges = model.edges
    .filter((e) => e.from !== e.to && model.nodes.has(e.from) && model.nodes.has(e.to))
    .map((e) => {
      const t = labelText(e), { w, h } = labelOf(e);
      return { id: `e${e.line}`, sources: [endAt(e, 'from')], targets: [endAt(e, 'to')], labels: t ? [{ text: t, width: w, height: h, layoutOptions: beside ? {} : { 'elk.edgeLabels.inline': 'true' } }] : [] };
    });
  // Wrapping into rows: only left-to-right flows. Top to bottom it would put columns side by side (wider), and
  // lanes keep the flow in one line.
  const wrapRows = !lanesOn && (!style.layout || style.layout === 'layered') && style.direction === 'RIGHT';
  const laid = tree ? { id: 'root' } : await elkLayout(await elk(), {
    id: 'root',
    layoutOptions: lanesOn
      // Lanes: only the position in the flow counts
      ? { ...elkLayoutOptions('layered', style.direction), 'elk.layered.spacing.nodeNodeBetweenLayers': '36' }
      : elkLayoutOptions(style.layout, style.direction),
    children: rootChildren,
    edges: elkEdges,
  } as never, wrapRows);

  if (seqs.get(container) !== seq) { (holder ?? wrap).remove(); return; }
  const rects = new Map<string, Rect>();
  /** ELK's rectangle of each group (it makes room for labels and routes inside), relative to a box in the group, so it moves along with the drawing. */
  const elkGroups = new Map<string, Rect & { anchor: string }>();
  const walk = (n: ElkNode, ox: number, oy: number) => {
    const x = ox + (n.x ?? 0), y = oy + (n.y ?? 0);
    if (n.id.startsWith('n:')) rects.set(n.id.slice(2), { x: x + PAD, y: y + PAD, w: n.width!, h: n.height! });
    for (const c of n.children ?? []) walk(c, x, y);
    const id = n.id.slice(2), anchor = n.id.startsWith('g:') ? [...model.nodes.keys()].find((m) => rects.has(m) && inGroup(m, id)) : undefined;
    if (anchor) { const a = rects.get(anchor)!; elkGroups.set(id, { x: x + PAD - a.x, y: y + PAD - a.y, w: n.width!, h: n.height!, anchor }); }
  };
  for (const c of (laid as ElkNode).children ?? []) walk(c, 0, 0);

  // Edge routes from ELK (only as long as neither end was moved by hand)
  type ElkEdge = { id: string; container?: string; sections?: { startPoint: P; endPoint: P; bendPoints?: P[] }[] };
  type P = { x: number; y: number };
  const offsets = new Map<string, P>([['root', { x: 0, y: 0 }]]);
  const walkOff = (n: ElkNode, ox: number, oy: number) => {
    const x = ox + (n.x ?? 0), y = oy + (n.y ?? 0);
    offsets.set(n.id, { x, y });
    for (const c of n.children ?? []) walkOff(c, x, y);
  };
  for (const c of (laid as ElkNode).children ?? []) walkOff(c, 0, 0);
  const routes = new Map<number, P[]>();
  for (const e of ((laid as unknown as { edges?: ElkEdge[] }).edges ?? [])) {
    const sec = e.sections?.[0];
    if (!sec) continue;
    const o = offsets.get(e.container ?? 'root') ?? { x: 0, y: 0 };
    routes.set(Number(e.id.slice(1)), [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint].map((p) => ({ x: p.x + o.x + PAD, y: p.y + o.y + PAD })));
  }
  // ELK's routes only in the layered layout: swimlanes move the boxes afterwards
  if (lanesOn || (style.layout ?? 'layered') !== 'layered') routes.clear();
  const laidTree = tree && layoutTree(tree, size, treeMode!, new Set([...model.nodes.values()].filter((n) => style.rank?.(n) === 'side').map((n) => n.id)));
  if (laidTree) for (const [id, r] of laidTree.rects) rects.set(id, { ...r, x: r.x + PAD, y: r.y + PAD });
  const manual = new Set<string>();

  // Swimlanes: position in the flow from ELK, lane from the text. Our own router lays routes around the boxes.
  let laneRects = new Map<string, Rect>();
  if (lanesOn) {
    const flowKey = laneDir === 'lr' ? 'x' : 'y';
    const laneNodes = [...model.nodes.values()].map((n) => {
      const r = rects.get(n.id)!;
      return { id: n.id, w: r.w, h: r.h, lane: laneOf(n), flow: r[flowKey] };
    });
    const order = [...model.groups.values()].filter((g) => !g.parent).map((g) => g.id);
    const res = layoutLanes(laneNodes, order, laneDir, { x: PAD, y: PAD });
    for (const [id, r] of res.rects) rects.set(id, r);
    laneRects = res.lanes;
  }

  // Apply pinned positions (not for swimlanes: there lane and flow determine the position)
  const pos = lanesOn ? {} : opts.positions ?? {};
  for (const [id, p] of Object.entries(pos)) {
    const r = rects.get(id);
    if (r) { r.x = p.x; r.y = p.y; manual.add(id); }
  }

  const groupRects = new Map<string, Rect>();
  const computeGroups = () => {
    groupRects.clear();
    const ordered = [...model.groups.values()].sort((a, b) => depth(b.id) - depth(a.id));
    for (const g of ordered) {
      const lane = laneRects.get(g.id);
      if (lane && !g.parent) { groupRects.set(g.id, { ...lane }); continue; }
      // ELK's rectangle as long as nothing in the group was moved by hand
      const e = elkGroups.get(g.id);
      if (e && ![...manual].some((id) => inGroup(id, g.id))) { const a = rects.get(e.anchor)!; groupRects.set(g.id, { x: a.x + e.x, y: a.y + e.y, w: e.w, h: e.h }); continue; }
      const inner: Rect[] = [];
      for (const n of model.nodes.values()) if (n.group === g.id && rects.has(n.id)) inner.push(rects.get(n.id)!, ...loopsOf(n.id));
      // ELK's routes inside the group: a wrapped row leads back around the outside of the boxes
      for (const e of model.edges) if (model.nodes.get(e.from)?.group === g.id && model.nodes.get(e.to)?.group === g.id && !manual.has(e.from) && !manual.has(e.to)) inner.push(...(routes.get(e.line) ?? []).map((p) => ({ ...p, w: 0, h: 0 })));
      for (const sub of model.groups.values()) if (sub.parent === g.id && groupRects.has(sub.id)) inner.push(groupRects.get(sub.id)!);
      if (!inner.length) { groupRects.set(g.id, { x: PAD, y: PAD, w: 160, h: 60 }); continue; }
      const x1 = Math.min(...inner.map((r) => r.x)) - 16, y1 = Math.min(...inner.map((r) => r.y)) - 34;
      const x2 = Math.max(...inner.map((r) => r.x + r.w)) + 16, y2 = Math.max(...inner.map((r) => r.y + r.h)) + 16;
      groupRects.set(g.id, { x: x1, y: y1, w: Math.max(x2 - x1, titleW.get(g.id)!), h: y2 - y1 });
    }
  };
  computeGroups();
  /** Lines and labels as last drawn (labels are placed while drawing). */
  let drawn: Rect[] = [];
  /** Everything that takes room: boxes, groups, self-loops, the ELK routes still in use (they may run around the outside), lines and labels as drawn. */
  const occupied = (): Rect[] => [...rects.values(), ...groupRects.values(), ...loopAreas(), ...drawn,
    ...model.edges.filter((e) => !manual.has(e.from) && !manual.has(e.to))
      .flatMap((e) => routes.get(e.line) ?? []).map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))];

  // The topmost or leftmost element (or the group around it) determines the margin: no empty space top/left,
  // even if everything was moved down/right by hand. Saved without this shift
  // (norm), so pinned and newly saved positions stay in the same coordinate system.
  let normX = 0, normY = 0;
  const normalize = () => {
    const all = occupied();
    const dx = all.length ? PAD - Math.min(...all.map((r) => r.x)) : 0;
    const dy = all.length ? PAD - Math.min(...all.map((r) => r.y)) : 0;
    if (!dx && !dy) return false;
    for (const r of rects.values()) { r.x += dx; r.y += dy; }
    for (const r of laneRects.values()) { r.x += dx; r.y += dy; }
    for (const p of [...routes.values()].flat()) { p.x += dx; p.y += dy; }
    normX += dx; normY += dy;
    computeGroups();
    return true;
  };
  normalize();
  /** Displayed position → saved position. */
  const stored = (x: number, y: number) => ({ x: Math.round(x - normX), y: Math.round(y - normY) });

  const place = () => {
    for (const [id, el] of nodeEls) {
      const r = rects.get(id)!;
      Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
      el.classList.toggle('sd-fixed', !!pos[id]);
    }
    // the size as drawn: max-width of the type may cut off the reserve pixel of the measured width
    for (const el of nodeEls.values()) if (el.dataset.shape) el.querySelector('.sd-shape path')!.setAttribute('d', NODE_SHAPES[el.dataset.shape].path(el.offsetWidth, el.offsetHeight));
    for (const [id, el] of groupEls) {
      const r = groupRects.get(id)!;
      Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    }
    drawn = drawEdges();
    const everything = [...rects.values(), ...groupRects.values(), ...loopAreas(), ...drawn];
    const W = Math.max(...everything.map((r) => r.x + r.w), 100) + PAD;
    const H = Math.max(...everything.map((r) => r.y + r.h), 40) + PAD;
    wrap.style.width = `${W}px`;
    wrap.style.height = `${H}px`;
    wrap.style.setProperty('--sd-w', `${W}px`);
    wrap.style.setProperty('--sd-h', `${H}px`);
    svg.setAttribute('width', String(W));
    svg.setAttribute('height', String(H));
  };

  const drawEdges = () => {
    svg.innerHTML = MARKER_DEFS;
    const pairCount = new Map<string, number>();
    type Route = { pts: P[]; label?: P; curve?: boolean };
    const items: { e: GEdge; a: Rect; b: Rect; k: number; rt: Route; back?: boolean }[] = [];
    const loops = loopAreas();
    const crossesLoop = (pts: P[]) => pts.slice(0, -1).some((p, i) => loops.some((o) => segmentHits(p, pts[i + 1], o, 0)));
    for (const e of model.edges) {
      const a = rects.get(e.from), b = rects.get(e.to);
      if (!a || !b) continue;
      const key = [e.from, e.to].sort().join('→');
      const k = pairCount.get(key) ?? 0;
      pairCount.set(key, k + 1);
      if (e.from === e.to) {
        const { w, h } = labelOf(e);
        items.push({ e, a, b, k, rt: selfLoop(a, style.direction, k, w, h) });
        continue;
      }
      // Tree: from the parent to the child (tree.ts); in a mind map a curve, below the main branches to the line under the text
      const link = laidTree && tree.parent.get(e.to) === e.from && !style.edge(e.arrow).dashed
        && treeLink(a, b, treeMode!, laidTree.beside.has(e.to), [tree.depth.get(e.from)! > 1, tree.depth.get(e.to)! > 1]);
      if (link) {
        items.push({ e, a, b, k, rt: { pts: link, curve: !!mind } });
        continue;
      }
      const back = !lanesOn && !tree && isBackEdge(a, b, style.direction);
      // ELK's route whenever there is one (it keeps lines apart, our router only avoids boxes): our own route when
      // an end was moved by hand (pinned or dragged), ELK has no routes (see above) or runs through a self-loop's room
      let pts = manual.has(e.from) || manual.has(e.to) ? undefined : routes.get(e.line);
      if (!pts || crossesLoop(pts)) {
        const obstacles = [...[...rects].filter(([id]) => id !== e.from && id !== e.to).map(([, r]) => r), ...loops];
        // Groups around neither end are kept out of too (lanes are not: every route crosses them), unless that leaves no route
        const foreign = [...groupRects].filter(([id]) => !laneRects.has(id) && !inGroup(e.from, id) && !inGroup(e.to, id)).map(([, r]) => r);
        pts = orthoRoute(a, b, [...obstacles, ...foreign], style.direction) ?? orthoRoute(a, b, obstacles, style.direction) ?? pts;
      }
      items.push({ e, a, b, k, back, rt: { pts: pts ? pts.map((p) => ({ ...p })) : straight(a, b, k) } });
    }
    // Lines of different edges on top of each other (also several edges between the same boxes): move apart
    const sep = items.map((it) => ({ from: it.e.from, to: it.e.to, pts: it.rt.pts }));
    separateRoutes(sep, rects);
    sep.forEach((s, n) => { items[n].rt.pts = s.pts; });
    // A line that meets the box of a drawn shape goes on to its outline (tip of a hexagon, head of a person, wave of a document)
    const toOutline = (id: string, p: P, from: P) => {
      const path = nodeEls.get(id)!.querySelector<SVGPathElement>('.sd-shape path'), r = rects.get(id)!, d = Math.hypot(p.x - from.x, p.y - from.y);
      if (!path || !d) return;
      for (let s = 0; s < 40; s++) {
        const x = p.x + (p.x - from.x) / d * s, y = p.y + (p.y - from.y) / d * s;
        if (path.isPointInFill({ x: x - r.x, y: y - r.y } as DOMPoint)) { p.x = x; p.y = y; return; }
      }
    };
    for (const { e, rt: { pts } } of items) if (e.from !== e.to) { toOutline(e.from, pts[0], pts[1]); toOutline(e.to, pts[pts.length - 1], pts[pts.length - 2]); }
    // Place labels together: on their own line, not on boxes, not on top of each other. A self-loop's label stays beside its arc.
    const labelled = items.filter((it) => labelText(it.e));
    const onLine = labelled.filter((it) => it.e.from !== it.e.to);
    const labelBox = (it: typeof items[number]) => { const { w, h } = labelOf(it.e), c = it.rt.label!; return { x: c.x - w / 2, y: c.y - h / 2, w, h }; };
    // Group titles as drawn (lanes: the whole title column or row), measured relative to their group
    const titles = [...groupEls].map(([id, el]): Rect => {
      const r = groupRects.get(id)!, g = el.getBoundingClientRect(), t = el.firstElementChild!.getBoundingClientRect(), z = g.width / r.w || 1;
      return { x: r.x + (t.left - g.left) / z, y: r.y + (t.top - g.top) / z, w: t.width / z, h: t.height / z };
    });
    const outlines = [...groupRects.values()].map((r) => [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }, { x: r.x, y: r.y }]);
    const spots = placeLabels(onLine.map((it) => {
      const { w, h } = labelOf(it.e);
      return { pts: it.rt.pts, w, h, line: items.indexOf(it) };
    }), [...rects.values(), ...titles, ...labelled.filter((it) => it.e.from === it.e.to).map(labelBox)], [...items.map((it) => it.rt.pts), ...outlines], beside);
    onLine.forEach((it, i) => { it.rt.label = spots[i]; });
    // Shorter lines on top; where one crosses a line below it, a halo in the background colour cuts a gap into that line
    // (the corners of a curve are its control points, not where it runs)
    const { order, over } = layerRoutes(items.map((it) => (it.rt.curve ? [] : it.rt.pts)));
    for (const n of order) {
      const it = items[n], branch = mind?.branch.get(it.e.to);
      drawEdge(svg, it.e, it.a, it.b, it.k, style, opts.interaction, it.rt, it.back ? BACK_RADIUS : undefined, over[n], labelOf(it.e));
      if (it.rt.curve && branch !== undefined) (svg.lastElementChild as SVGElement).style.setProperty('--sd-branch', BRANCH(branch));
    }
    // Put labels above all lines, so no other connection strikes through them
    for (const fo of [...svg.querySelectorAll('foreignObject')]) svg.appendChild(fo);
    // Room the lines and labels take
    return [...items.flatMap((it) => it.rt.pts.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 }))),
      ...labelled.map(labelBox)];
  };

  place();
  // Labels are placed while drawing: one wider than the room beside its line (left of a line at the left edge) moves everything again
  if (normalize()) place();
  // For editors that compute positions from the display themselves (Alt+arrow in the graph editor)
  wrap.dataset.normX = String(normX);
  wrap.dataset.normY = String(normY);
  describeGraph(wrap, [groupLayer, svg, nodeLayer], model, nodeEls, opts.label);
  holder?.replaceWith(wrap);
  wrap.style.visibility = '';
  wrap.style.position = 'relative';
  childrenWith(container, 'sd-legend').forEach((o) => o.remove());
  // A mind map shows depth and branch by place and colour, its kinds and lines would not match the samples
  const legend = mind ? undefined : drawLegend(model, style);
  if (legend) { legend.className += look; wrap.after(legend); }
  // Preview: take over the focus if the old area had it or it is nowhere (e.g. after the dialog),
  // so Delete/Enter keep acting on the selected element
  const focused = container instanceof ShadowRoot ? container.activeElement : document.activeElement;
  const hadFocus = childrenWith(container, 'sd-graph').some((o) => o !== wrap && !!focused && (o === focused || o.contains(focused)));
  // Editor: boxes and groups slide from their old place to the new one, so a new layout does not take away the picture;
  // the lines are hidden meanwhile and appear once the boxes are there
  const before = opts.interaction && !matchMedia('(prefers-reduced-motion: reduce)').matches ? childrenWith(container, 'sd-graph').find((o) => o !== wrap) : undefined;
  if (before) {
    let moved = false;
    for (const el of [...nodeEls.values(), ...groupEls.values()]) {
      const was = before.querySelector<HTMLElement>(`:scope > div > .${el.classList[0]}[data-id="${CSS.escape(el.dataset.id!)}"]`);
      const dx = was ? parseFloat(was.style.left) - parseFloat(el.style.left) : 0, dy = was ? parseFloat(was.style.top) - parseFloat(el.style.top) : 0;
      if (!dx && !dy) continue;
      moved = true;
      el.animate({ transform: [`translate(${dx}px, ${dy}px)`, 'none'] }, { duration: 200, easing: 'ease-out' });
    }
    if (moved) svg.animate({ opacity: [0, 0, 1], offset: [0, 0.8, 1] }, { duration: 260 });
  }
  childrenWith(container, 'sd-graph').forEach((o) => { if (o !== wrap) o.remove(); });
  if (opts.interaction?.moveOnly && (opts.interaction.selectedNodes.length || opts.interaction.selected) && (hadFocus || document.activeElement === document.body || !document.activeElement)) {
    wrap.tabIndex = -1;
    wrap.focus({ preventScroll: true });
  }

  // -------------------------------------------------------------------------------------------
  // Interaction
  const it = opts.interaction;
  if (!it) return;

  const sel = it.selected;
  const selNodes = new Set(it.selectedNodes);
  for (const id of selNodes) nodeEls.get(id)?.classList.add('sd-selected');
  if (sel?.kind === 'group') groupEls.get(sel.id)?.classList.add('sd-selected');
  const isBackground = (t: EventTarget | null) => t === wrap || t === svg || (t as Element)?.classList?.contains('sd-graph-edges');
  const freeSpot = (t: EventTarget | null) => isBackground(t) || (t as Element)?.classList?.contains('sd-group') || (t as Element)?.classList?.contains('sd-group-label');
  // Clear only shortly after the click: on a double-click the selection should stay (the new element is connected to it)
  let clearTimer = 0;

  if (it.moveOnly) {
    // Focus on the area, so Delete/Enter (commands in the "preview" scope) work
    wrap.tabIndex = -1;
    // Button "＋ Element": below the selected element, otherwise below everything
    if (it.onAddAt) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'sd-add';
      add.textContent = t('graph.drawAddElement');
      add.title = t('graph.drawAddElementTitle');
      add.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      add.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const s = selNodes.size === 1 ? rects.get([...selNodes][0]) : undefined;
        if (s) { it.onAddAt!(stored(s.x, s.y + s.h + 70), model.nodes.get([...selNodes][0])?.group); return; }
        const bottom = Math.max(PAD, ...[...rects.values(), ...groupRects.values()].map((r) => r.y + r.h));
        it.onAddAt!(stored(PAD, bottom + 40), undefined);
      });
      wrap.appendChild(add);
    }
    // Preview: click on an empty area clears the selection
    wrap.addEventListener('click', (ev) => {
      if (!freeSpot(ev.target) || !selNodes.size || ev.detail > 1) return;
      clearTimeout(clearTimer);
      clearTimer = window.setTimeout(() => it.onSelect(null), 280);
    });
  }
  const inside = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  /** Innermost group at a point of the drawing. */
  const groupAt = (x: number, y: number) => {
    let group: string | undefined, area = Infinity;
    for (const [gid, r] of groupRects) if (inside(r, x, y) && r.w * r.h < area) { group = gid; area = r.w * r.h; }
    return group;
  };
  // Double-click on an empty area adds an element there
  wrap.addEventListener('dblclick', (ev) => {
    clearTimeout(clearTimer);
    if (!freeSpot(ev.target) || !it.onAddAt) return;
    ev.preventDefault();
    const wr = wrap.getBoundingClientRect(), scale = scaleOf(wrap);
    const x = (ev.clientX - wr.left) / scale, y = (ev.clientY - wr.top) / scale;
    it.onAddAt(stored(x - 70, y - 25), groupAt(x, y));
  });
  /**
   * Drags a dashed line from `start` (a point of the drawing) to the pointer; the element under the pointer (other than
   * `skip`) is outlined. On release `drop` gets that element, if any, and the point.
   */
  const dragLine = (ev: PointerEvent, start: { x: number; y: number }, skip: string, drop: (target: string | undefined, x: number, y: number) => void) => {
    ev.preventDefault();
    ev.stopPropagation();
    const h = ev.target as HTMLElement;
    try { h.setPointerCapture(ev.pointerId); } catch { /* synthetische Ereignisse */ }
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('class', 'sd-connect-line');
    line.setAttribute('x1', String(start.x));
    line.setAttribute('y1', String(start.y));
    svg.appendChild(line);
    const wr = wrap.getBoundingClientRect(), z = scaleOf(wrap);
    let target: string | undefined;
    const at = (e: PointerEvent) => {
      const x = (e.clientX - wr.left) / z, y = (e.clientY - wr.top) / z;
      return { x, y, id: [...rects].find(([tid, r]) => tid !== skip && inside(r, x, y))?.[0] };
    };
    const move = (e: PointerEvent) => {
      const p = at(e);
      line.setAttribute('x2', String(p.x));
      line.setAttribute('y2', String(p.y));
      if (p.id === target) return;
      if (target) nodeEls.get(target)?.classList.remove('sd-drop');
      if ((target = p.id)) nodeEls.get(target)?.classList.add('sd-drop');
    };
    const up = (e: PointerEvent) => {
      h.removeEventListener('pointermove', move);
      h.removeEventListener('pointerup', up);
      line.remove();
      if (target) nodeEls.get(target)?.classList.remove('sd-drop');
      const p = at(e);
      drop(p.id, p.x, p.y);
    };
    h.addEventListener('pointermove', move);
    h.addEventListener('pointerup', up);
  };
  // Selection rectangle on an empty area
  if (!it.moveOnly) wrap.addEventListener('pointerdown', (ev) => {
    if (!isBackground(ev.target) || (ev.target as Element).closest?.('[data-line]')) return;
    ev.preventDefault();
    const wr = wrap.getBoundingClientRect(), z = scaleOf(wrap);
    const sx = (ev.clientX - wr.left) / z, sy = (ev.clientY - wr.top) / z;
    const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    const band = document.createElement('div');
    band.className = 'sd-rubber';
    let active = false;
    try { wrap.setPointerCapture(ev.pointerId); } catch { /* synthetische Ereignisse */ }
    const move = (e: PointerEvent) => {
      const x = (e.clientX - wr.left) / z, y = (e.clientY - wr.top) / z;
      if (!active && Math.hypot(x - sx, y - sy) < 4) return;
      if (!active) { active = true; wrap.appendChild(band); }
      Object.assign(band.style, { left: `${Math.min(sx, x)}px`, top: `${Math.min(sy, y)}px`, width: `${Math.abs(x - sx)}px`, height: `${Math.abs(y - sy)}px` });
    };
    const up = (e: PointerEvent) => {
      wrap.removeEventListener('pointermove', move);
      wrap.removeEventListener('pointerup', up);
      band.remove();
      if (!active) { if (!additive) it.onSelect(null); return; }
      const x = (e.clientX - wr.left) / z, y = (e.clientY - wr.top) / z;
      const x1 = Math.min(sx, x), y1 = Math.min(sy, y), x2 = Math.max(sx, x), y2 = Math.max(sy, y);
      const hit = [...rects].filter(([, r]) => r.x < x2 && r.x + r.w > x1 && r.y < y2 && r.y + r.h > y1).map(([id]) => id);
      it.onSelectNodes(hit, additive);
    };
    wrap.addEventListener('pointermove', move);
    wrap.addEventListener('pointerup', up);
  });
  if (!it.moveOnly) for (const [id, el] of groupEls) {
    el.querySelector('.sd-group-label')!.addEventListener('click', (ev) => { ev.stopPropagation(); it.onSelect({ kind: 'group', id }); });
  }
  svg.addEventListener('click', (ev) => {
    const t = (ev.target as Element).closest('[data-line]');
    if (!t) return;
    if (it.moveOnly) wrap.focus({ preventScroll: true });
    it.onSelect({ kind: 'edge', line: Number(t.getAttribute('data-line')) });
  });
  svg.addEventListener('dblclick', (ev) => {
    const t = (ev.target as Element).closest('[data-line]');
    if (t) { ev.stopPropagation(); it.onEditEdge?.(Number(t.getAttribute('data-line'))); }
  });

  for (const [id, el] of nodeEls) {
    el.addEventListener('dblclick', () => it.onEditNode?.(id));
    el.addEventListener('pointerdown', (ev) => {
      if ((ev.target as Element).closest('.sd-connect')) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (it.moveOnly) wrap.focus({ preventScroll: true });
      const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
      if (additive) { it.onSelectNodes([id], true); return; }
      // Dragging moves all selected nodes if this one belongs to them
      const group = selNodes.has(id) && selNodes.size > 1 ? [...selNodes] : [id];
      const starts = new Map(group.map((g) => [g, { ...rects.get(g)! }]));
      const sx = ev.clientX, sy = ev.clientY, z = scaleOf(wrap);
      const sc = scrollParent(wrap);
      // Initial scroll values; updated when the area is shifted
      let s0x = sc?.scrollLeft ?? 0, s0y = sc?.scrollTop ?? 0;
      // Total shift of the area while dragging (extended to the top/left)
      let shiftX = 0, shiftY = 0;
      let last: PointerEvent | null = null;
      let raf = 0;
      let moved = false;
      // Alignment guides: the other elements (moved along when the area shifts) and one line per axis
      const others = [...rects].filter(([g]) => !starts.has(g)).map(([, r]) => r);
      const guides = ['x', 'y'].map((a) => Object.assign(document.createElement('div'), { className: `sd-guide sd-guide-${a}` }));
      try { el.setPointerCapture(ev.pointerId); } catch { /* synthetische Ereignisse */ }
      const update = () => {
        const e = last!;
        // Pointer and scroll position are in screen pixels, the positions in unscaled ones
        const dx = (e.clientX - sx + ((sc?.scrollLeft ?? 0) - s0x)) / z;
        const dy = (e.clientY - sy + ((sc?.scrollTop ?? 0) - s0y)) / z;
        if (!moved && Math.hypot(dx, dy) < 4) return;
        moved = true;
        // An edge or centre near a neighbour's snaps to it and shows a guide; otherwise the 4 px grid applies
        const box = [...starts.values()];
        const x0 = Math.min(...box.map((r) => r.x)), y0 = Math.min(...box.map((r) => r.y));
        const n = snapToNeighbours({ x: x0 + dx, y: y0 + dy, w: Math.max(...box.map((r) => r.x + r.w)) - x0, h: Math.max(...box.map((r) => r.y + r.h)) - y0 }, others);
        const ddx = n.x === undefined ? Math.round(dx / 4) * 4 : dx + n.dx, ddy = n.y === undefined ? Math.round(dy / 4) * 4 : dy + n.dy;
        for (const [g, st] of starts) {
          const r = rects.get(g)!;
          r.x = st.x + ddx;
          r.y = st.y + ddy;
          manual.add(g);
          nodeEls.get(g)?.classList.add('sd-dragging');
        }
        computeGroups();
        // Something sticks out at the top/left: shift the whole area and compensate the scroll position,
        // so nothing jumps and new room appears above/left
        const all = occupied();
        const gx = Math.max(0, PAD - Math.min(...all.map((r) => r.x)));
        const gy = Math.max(0, PAD - Math.min(...all.map((r) => r.y)));
        if (!lanesOn && (gx || gy)) {
          for (const r of rects.values()) { r.x += gx; r.y += gy; }
          for (const pt of [...routes.values()].flat()) { pt.x += gx; pt.y += gy; }
          for (const st of starts.values()) { st.x += gx; st.y += gy; }
          shiftX += gx; shiftY += gy;
          computeGroups();
        }
        // The guide lies where the neighbour is now (moved along with the area)
        [n.x, n.y].forEach((at, i) => {
          if (at === undefined) { guides[i].remove(); return; }
          guides[i].style[i ? 'top' : 'left'] = `${at + (lanesOn ? 0 : i ? gy : gx)}px`;
          wrap.appendChild(guides[i]);
        });
        place();
        if (sc && (gx || gy)) {
          sc.scrollLeft += gx * z; sc.scrollTop += gy * z;
          s0x += gx * z; s0y += gy * z;
        }
      };
      // Scroll on automatically at the edge of the visible area
      const EDGE = 36;
      const autoScroll = () => {
        raf = 0;
        if (!sc || !last) return;
        const b = sc.getBoundingClientRect();
        const speed = (d: number) => Math.ceil((EDGE - d) / 3);
        let vx = 0, vy = 0;
        if (last.clientX < b.left + EDGE) vx = -speed(last.clientX - b.left);
        else if (last.clientX > b.right - EDGE) vx = speed(b.right - last.clientX);
        if (last.clientY < b.top + EDGE) vy = -speed(last.clientY - b.top);
        else if (last.clientY > b.bottom - EDGE) vy = speed(b.bottom - last.clientY);
        if (!vx && !vy) return;
        const bx = sc.scrollLeft, by = sc.scrollTop;
        sc.scrollLeft += vx; sc.scrollTop += vy;
        // Reached the start: still allow dragging further up/left (the area grows there)
        if (sc.scrollLeft === bx && vx < 0) s0x -= vx;
        if (sc.scrollTop === by && vy < 0) s0y -= vy;
        update();
        raf = requestAnimationFrame(autoScroll);
      };
      const move = (e: PointerEvent) => {
        last = e;
        update();
        if (moved && !raf) raf = requestAnimationFrame(autoScroll);
      };
      const up = () => {
        cancelAnimationFrame(raf);
        raf = 0;
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        for (const g of group) nodeEls.get(g)?.classList.remove('sd-dragging');
        guides.forEach((g) => g.remove());
        // Saved without the shift of the area, so other pinned positions still fit
        // (drawing shifts everything anyway so that nothing sticks out at the top/left)
        if (moved && lanesOn) {
          // The lane under the center determines the new assignment; the position in the flow is recomputed
          const changes: Record<string, string> = {};
          for (const g of group) {
            const r = rects.get(g)!, n = model.nodes.get(g);
            const lane = laneAt(laneRects, r.x + r.w / 2, r.y + r.h / 2, laneDir);
            if (n && lane !== undefined && lane !== laneOf(n)) changes[g] = lane;
          }
          if (Object.keys(changes).length && it.onLane) it.onLane(changes);
          else {
            for (const [g, st] of starts) Object.assign(rects.get(g)!, st);
            computeGroups();
            place();
          }
        } else if (moved) it.onMove(Object.fromEntries(group.map((g) => [g, stored(rects.get(g)!.x - shiftX, rects.get(g)!.y - shiftY)])));
        else if (!(selNodes.has(id) && selNodes.size === 1)) it.onSelectNodes([id], false);
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
    });

    // Connect: a handle on each side, shown on hover; released on an empty area it adds a connected element there
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const h = document.createElement('div');
      h.className = `sd-connect sd-connect-${side}`;
      h.title = t('graph.drawConnectHandle');
      el.appendChild(h);
      h.addEventListener('pointerdown', (ev) => {
        const r = rects.get(id)!;
        const start = { x: r.x + (side === 'left' ? 0 : side === 'right' ? r.w : r.w / 2), y: r.y + (side === 'top' ? 0 : side === 'bottom' ? r.h : r.h / 2) };
        dragLine(ev, start, id, (target, x, y) => {
          if (target) it.onConnect(id, target);
          else if (!inside(r, x, y) && Math.hypot(x - start.x, y - start.y) > 20) it.onAddAt?.(stored(x - 70, y - 25), groupAt(x, y), id);
        });
      });
    }
  }
  // Ends of the selected connection: grips to drag an end onto another element (above the boxes, unlike the line)
  const edge = sel?.kind === 'edge' && it.onReconnect ? model.edges.find((x) => x.line === sel.line) : undefined;
  const path = edge && svg.querySelector<SVGPathElement>(`.sd-edge[data-line="${edge.line}"] .sd-edge-line`);
  if (path && edge) {
    const ends = { from: path.getPointAtLength(0), to: path.getPointAtLength(path.getTotalLength()) };
    for (const end of ['from', 'to'] as const) {
      const g = document.createElement('div');
      g.className = 'sd-edge-grip';
      g.dataset.end = end;
      g.title = t('graph.drawEdgeGrip');
      Object.assign(g.style, { left: `${ends[end].x}px`, top: `${ends[end].y}px` });
      wrap.appendChild(g);
      g.addEventListener('pointerdown', (ev) => dragLine(ev, ends[end === 'from' ? 'to' : 'from'], edge[end], (target) => {
        if (target) it.onReconnect!(edge.line, end, target);
      }));
    }
  }
}

/** Arrowheads shared by graphs and the sequence diagram: a small filled triangle for synchronous and default, an open angle for asynchronous and optional (dashed). */
export const ARROW_MARKERS = `<marker id="m-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M0,0.6 L10,5 L0,9.4 z" class="sd-mk-head"/></marker>
  <marker id="m-arrow-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse"><path d="M2,1 L9,5 L2,9" class="sd-mk-line"/></marker>`;

const MARKER_DEFS = `<defs>
  ${ARROW_MARKERS}
  <marker id="m-triangle-open" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="13" markerHeight="13" orient="auto-start-reverse"><path d="M1,1 L11,6 L1,11 z" class="sd-mk-open"/></marker>
  <marker id="m-diamond" viewBox="0 0 14 10" refX="13" refY="5" markerWidth="14" markerHeight="10" orient="auto-start-reverse"><path d="M1,5 L7,1 L13,5 L7,9 z" class="sd-mk-fill"/></marker>
  <marker id="m-one" viewBox="0 0 14 14" refX="13" refY="7" markerWidth="14" markerHeight="14" orient="auto-start-reverse"><path d="M1,7 L13,7 M6,1 L6,13" class="sd-mk-open" fill="none"/></marker>
  <marker id="m-crowfoot" viewBox="0 0 14 14" refX="13" refY="7" markerWidth="14" markerHeight="14" orient="auto-start-reverse"><path d="M1,7 L13,7 M13,1 L1,7 L13,13" class="sd-mk-open" fill="none"/></marker>
  <marker id="m-diamond-open" viewBox="0 0 14 10" refX="13" refY="5" markerWidth="14" markerHeight="10" orient="auto-start-reverse"><path d="M1,5 L7,1 L13,5 L7,9 z" class="sd-mk-open"/></marker>
  <filter id="sd-sketch" filterUnits="userSpaceOnUse" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency=".02" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="4"/></filter>
</defs>`;

function clip(r: Rect, tx: number, ty: number): [number, number] {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const sx = (r.w / 2 + 2) / Math.abs(dx || 1e-9), sy = (r.h / 2 + 2) / Math.abs(dy || 1e-9);
  const s = Math.min(sx, sy);
  return [cx + dx * s, cy + dy * s];
}

/** Straight connection from border to border; several edges between the same boxes are offset sideways. */
function straight(a: Rect, b: Rect, k: number): { x: number; y: number }[] {
  const ac = [a.x + a.w / 2, a.y + a.h / 2], bc = [b.x + b.w / 2, b.y + b.h / 2];
  const len = Math.hypot(bc[0] - ac[0], bc[1] - ac[1]) || 1;
  const nx = -(bc[1] - ac[1]) / len, ny = (bc[0] - ac[0]) / len;
  const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 14;
  const [x1, y1] = clip(a, bc[0] + nx * off, bc[1] + ny * off);
  const [x2, y2] = clip(b, ac[0] + nx * off, ac[1] + ny * off);
  return [{ x: x1 + nx * off, y: y1 + ny * off }, { x: x2 + nx * off, y: y2 + ny * off }];
}

/** Line style and arrowheads of an edge, also for its sample in the legend. */
function lineLook(p: SVGPathElement, st: ReturnType<GraphStyle['edge']>) {
  p.setAttribute('class', 'sd-edge-line' + (st.dashed ? ' sd-dashed' : ''));
  // a dashed arrow is asynchronous or optional: open angle instead of the filled triangle
  const mk = (m: Marker) => `url(#m-${m}${m === 'arrow' && st.dashed ? '-open' : ''})`;
  if (st.end && st.end !== 'none') p.setAttribute('marker-end', mk(st.end));
  if (st.start && st.start !== 'none') p.setAttribute('marker-start', mk(st.start));
}

/** What the legend explains: the arrows used, if two or more, and the kinds used, if three or more. */
export function legendEntries(model: GraphModel, legend: GraphStyle['legend']): { arrows: string[]; kinds: string[] } {
  if (!legend) return { arrows: [], kinds: [] };
  const nodes = [...model.nodes.values()];
  const arrows = Object.keys(legend.arrows).filter((a) => model.edges.some((e) => e.arrow === a));
  const kinds = Object.keys(legend.kinds).filter((k) => nodes.some((n) => n.tags.includes(k)));
  return { arrows: arrows.length >= 2 ? arrows : [], kinds: kinds.length >= 3 ? kinds : [] };
}

/** Size a shape's outline is computed for in the legend, scaled down there (only its line keeps its width). */
const SAMPLE = { w: 84, h: 60 };

/** Legend below the drawing: each sample is drawn like the diagram (same classes, outline, line and arrowheads), only small. */
function drawLegend(model: GraphModel, style: GraphStyle): HTMLElement | undefined {
  const { arrows, kinds } = legendEntries(model, style.legend);
  if (!arrows.length && !kinds.length) return undefined;
  const NS = 'http://www.w3.org/2000/svg';
  const box = document.createElement('div');
  box.className = 'sd-legend';
  const entry = (sample: Element, text: string) => {
    sample.setAttribute('aria-hidden', 'true');
    const s = document.createElement('span');
    s.append(sample, text);
    box.append(s);
  };
  for (const k of kinds) {
    const n: GNode = { id: k, label: '', tags: [k], desc: '', members: [], memberLines: [] };
    const el = document.createElement('span');
    el.className = `sd-node ${style.nodeClass(n)}`;
    const shape = style.shape?.(n);
    if (shape && NODE_SHAPES[shape]) {
      el.dataset.shape = shape;
      const s = document.createElementNS(NS, 'svg');
      s.classList.add('sd-shape');
      s.setAttribute('viewBox', `0 0 ${SAMPLE.w} ${SAMPLE.h}`);
      s.setAttribute('preserveAspectRatio', 'none');
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', NODE_SHAPES[shape].path(SAMPLE.w, SAMPLE.h));
      s.append(p);
      el.append(s);
    }
    entry(el, style.legend!.kinds[k]);
  }
  for (const a of arrows) {
    const s = document.createElementNS(NS, 'svg');
    s.classList.add('sd-legend-line');
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M2,8 H46');
    lineLook(p, style.edge(a));
    s.append(p);
    entry(s, style.legend!.arrows[a]);
  }
  return box;
}

function drawEdge(svg: SVGSVGElement, e: GEdge, a: Rect, b: Rect, k: number, style: GraphStyle, it?: Interaction, route?: { pts: { x: number; y: number }[]; label?: { x: number; y: number }; curve?: boolean }, radius?: number, halo: Crossing[] = [], lab?: LabelLayout) {
  const st = style.edge(e.arrow);
  const ac = [a.x + a.w / 2, a.y + a.h / 2], bc = [b.x + b.w / 2, b.y + b.h / 2];
  // Offset several edges between the same nodes sideways
  const len = Math.hypot(bc[0] - ac[0], bc[1] - ac[1]) || 1;
  const nx = -(bc[1] - ac[1]) / len, ny = (bc[0] - ac[0]) / len;
  const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 14;
  const [x1, y1] = clip(a, bc[0] + nx * off, bc[1] + ny * off);
  const [x2, y2] = clip(b, ac[0] + nx * off, ac[1] + ny * off);
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('class', 'sd-edge' + (it?.selected?.kind === 'edge' && it.selected.line === e.line ? ' sd-selected' : ''));
  g.setAttribute('data-line', String(e.line));
  g.setAttribute('data-from', e.from);
  g.setAttribute('data-to', e.to);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  let lx = (x1 + x2) / 2 + nx * off, ly = (y1 + y2) / 2 + ny * off;
  if (route) {
    const [s, c1, c2, z] = route.pts;
    p.setAttribute('d', route.curve ? `M${s.x},${s.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${z.x},${z.y}` : roundedPath(route.pts, radius));
    if (route.label) { lx = route.label.x; ly = route.label.y; }
    else { const m = Math.floor((route.pts.length - 1) / 2); lx = (route.pts[m].x + route.pts[m + 1].x) / 2; ly = (route.pts[m].y + route.pts[m + 1].y) / 2; }
  } else {
    p.setAttribute('d', `M${x1 + nx * off},${y1 + ny * off} L${x2 + nx * off},${y2 + ny * off}`);
  }
  lineLook(p, st);
  const hit = p.cloneNode() as SVGPathElement;
  hit.setAttribute('class', 'sd-edge-hit');
  hit.removeAttribute('marker-end');
  hit.removeAttribute('marker-start');
  g.append(hit, p);
  if (halo.length) {
    const h = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    h.setAttribute('class', 'sd-edge-halo');
    h.setAttribute('d', halo.map((c) => c.along === 'x' ? `M${c.x - HALO},${c.y} h${2 * HALO}` : `M${c.x},${c.y - HALO} v${2 * HALO}`).join(' '));
    g.insertBefore(h, p);
  }
  // Texts at the ends (multiplicities): beside the line, past the arrowhead, running away from the box. The start's text
  // above or right of the line, the end's below or left, so on a short line they do not run into each other.
  if (route && e.ends) {
    const n = route.pts.length;
    for (const [text, p, q, mark, side] of [[e.ends[0], route.pts[0], route.pts[1], st.start, -1], [e.ends[1], route.pts[n - 1], route.pts[n - 2], st.end, 1]] as const) {
      if (!text) continue;
      const flat = Math.abs(q.x - p.x) > Math.abs(q.y - p.y), dir = Math.sign(flat ? q.x - p.x : q.y - p.y), off = mark && mark !== 'none' ? END_PAST_MARK : END_GAP;
      const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      t.setAttribute('class', 'sd-edge-end');
      t.setAttribute('x', String(flat ? p.x + dir * off : p.x - side * END_GAP));
      t.setAttribute('y', String(flat ? p.y + side * END_GAP : p.y + dir * (off + END_GAP)));
      t.setAttribute('text-anchor', (flat ? dir : -side) < 0 ? 'end' : 'start');
      t.setAttribute('dominant-baseline', flat ? (side < 0 ? 'auto' : 'hanging') : 'central');
      t.textContent = text;
      g.appendChild(t);
    }
  }
  const label = [e.label, ...e.tags.map((t) => `[${t}]`)].filter(Boolean).join(' ');
  if (label && lab) {
    // A margin around the label's size, so a slightly different rendering is not clipped
    const fo = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject');
    fo.setAttribute('x', String(lx - lab.w / 2 - 10));
    fo.setAttribute('y', String(ly - lab.h / 2 - 10));
    fo.setAttribute('width', String(lab.w + 20));
    fo.setAttribute('height', String(lab.h + 20));
    fo.setAttribute('data-line', String(e.line));
    fo.setAttribute('data-from', e.from);
    fo.setAttribute('data-to', e.to);
    const div = document.createElement('div');
    div.className = 'sd-edge-label-wrap';
    const span = document.createElement('span');
    span.className = 'sd-edge-label';
    const step = style.numbered ? splitStep(label) : { text: label };
    if (step.step) {
      span.classList.add('sd-edge-label-step');
      const num = document.createElement('span');
      num.className = 'sd-step';
      num.textContent = step.step;
      span.append(num);
      if (step.text) span.append(document.createTextNode(lab.lines.join('\n')));
    } else if (lab.runs) {
      span.classList.add('sd-edge-label-parts');
      lab.runs.forEach((line, i) => line.forEach((r, j) => {
        const part = document.createElement('span');
        part.className = `sd-label-${r.part}`;
        part.textContent = r.text;
        span.append(i && !j ? '\n' : j ? ' ' : '', part);
      }));
    } else span.textContent = lab.lines.join('\n');
    div.appendChild(span);
    fo.appendChild(div);
    g.appendChild(fo);
  }
  svg.appendChild(g);
}

/** Colour of a mind map's main branch: the theme's series colours in turn */
const BRANCH = (i: number) => `var(--doc-series-${i % 4 + 1})`;

/** Distance of an end text (multiplicity) from its line and from the box, or from the box past an arrowhead (the diamond is the longest) */
const END_GAP = 6, END_PAST_MARK = 24;

/** Half the length of a halo along the upper line: enough to cover the lower line and its selection outline. */
const HALO = 4;

/** Corner radius of back edges: a wider arc sets the loop apart from the main flow. */
const BACK_RADIUS = 20;

/** Orthogonal path with rounded corners (radius r, at most half of each adjoining segment). */
function roundedPath(pts: { x: number; y: number }[], radius = 8): string {
  if (pts.length < 3) return `M${pts[0].x},${pts[0].y} L${pts[pts.length - 1].x},${pts[pts.length - 1].y}`;
  let d = `M${pts[0].x},${pts[0].y}`;
  // Rounding noise (309.0999… vs 309.1) is no direction: it would slant the whole segment by r
  const dir = (v: number) => (Math.abs(v) < 0.5 ? 0 : Math.sign(v));
  for (let i = 1; i < pts.length - 1; i++) {
    const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1];
    const r = Math.min(radius, Math.hypot(p1.x - p0.x, p1.y - p0.y) / 2, Math.hypot(p2.x - p1.x, p2.y - p1.y) / 2);
    const a = { x: p1.x - dir(p1.x - p0.x) * r, y: p1.y - dir(p1.y - p0.y) * r };
    const b = { x: p1.x + dir(p2.x - p1.x) * r, y: p1.y + dir(p2.y - p1.y) * r };
    d += ` L${a.x},${a.y} Q${p1.x},${p1.y} ${b.x},${b.y}`;
  }
  const last = pts[pts.length - 1];
  return d + ` L${last.x},${last.y}`;
}

/** Text in the document language (the description belongs to the content, not to the app). */
const dt = (key: MessageKey, params?: Params) => translate(docLang(), key, params);

/**
 * Text version for screen readers. The drawing (positioned boxes, lines in SVG) does not say who is connected to
 * whom, so it is hidden from assistive technology and a visually hidden list of the elements and connections,
 * built from the model, takes its place.
 */
function describeGraph(wrap: HTMLElement, layers: Element[], model: GraphModel, nodeEls: Map<string, HTMLElement>, label?: string) {
  for (const layer of layers) layer.setAttribute('aria-hidden', 'true');
  wrap.setAttribute('role', 'figure');
  if (label) wrap.setAttribute('aria-label', label);
  const nameOf = (id: string) => model.nodes.get(id)?.label || id;
  // What the box shows (name, kind, description), each part on its own; plain boxes only have their name
  const nodeText = (n: GNode) => {
    const el = nodeEls.get(n.id);
    const parts = el ? Array.from(el.children, (c) => (c.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean) : [];
    const text = parts.length ? parts.join(', ') : n.label;
    return n.group ? dt('graph.a11yInGroup', { text, group: n.group }) : text;
  };
  const edgeText = (e: GEdge) => e.label
    ? dt('graph.a11yEdgeLabel', { from: nameOf(e.from), to: nameOf(e.to), label: e.label })
    : dt('graph.a11yEdge', { from: nameOf(e.from), to: nameOf(e.to) });
  const sr = document.createElement('div');
  sr.className = 'sd-sr';
  const list = (title: string, items: string[]) => {
    if (!items.length) return;
    const ul = document.createElement('ul');
    ul.setAttribute('aria-label', title);
    for (const it of items) ul.appendChild(Object.assign(document.createElement('li'), { textContent: it }));
    sr.appendChild(ul);
  };
  list(dt('graph.a11yElements'), Array.from(model.nodes.values(), nodeText));
  list(dt('graph.a11yConnections'), model.edges.map(edgeText));
  wrap.appendChild(sr);
}

/** Smallest scale for a diagram wider than the text column: below it the text gets too small to read. */
export const MIN_FIT_SCALE = 0.6;

// Shrinking to the column: only inside a container named sd-column (editor and read mode: .cm-lp-body,
// built page: .sd-doc), so the graph editor, the full screen, print and `dyadox render` keep the natural size.
// transform instead of zoom: zoom lays out the text again at the smaller size, and labels wrap differently than
// measured. The negative margins give back the height and width the transform does not shrink (the width counts
// where the diagram scrolls in its own element: an embedded .viz, the built page).
// tan(atan2(a, b)) is a / b as a plain number; −1px keeps rounding from causing a scroll bar.
// The element sets its natural size as --sd-w and --sd-h (also the sequence diagram).
export const fitToColumn = (sel: string) => `@container sd-column (min-width: 0) {
  ${sel} { --sd-z: clamp(${MIN_FIT_SCALE}, tan(atan2(100cqi - 1px, var(--sd-w))), 1);
    transform: scale(var(--sd-z)); transform-origin: 0 0; margin-bottom: calc(var(--sd-h) * (var(--sd-z) - 1) + 4px);
    margin-right: calc(var(--sd-w) * (var(--sd-z) - 1)); }
}`;
export const GRAPH_CSS = `
.sd-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }
.sd-lanes .sd-lane { border-radius: 0; background: color-mix(in srgb, var(--doc-primary) 3%, transparent); border-color: var(--doc-border); }
.sd-lanes .sd-lane.sd-lane-alt { background: color-mix(in srgb, var(--doc-text) 2.5%, transparent); }
.sd-lanes-lr .sd-lane + .sd-lane { border-top: none; }
.sd-lanes-tb .sd-lane + .sd-lane { border-left: none; }
.sd-lanes .sd-lane > .sd-group-label { display: flex; align-items: center; justify-content: center; text-align: center; box-sizing: border-box;
  font-size: 12.5px; color: var(--doc-text); padding: 6px 10px; background: color-mix(in srgb, var(--doc-primary) 6%, transparent); }
.sd-lanes-lr .sd-lane > .sd-group-label { left: 0; top: 0; bottom: 0; width: 120px; border-right: 1px solid var(--doc-border); }
.sd-lanes-tb .sd-lane > .sd-group-label { left: 0; top: 0; right: 0; height: 40px; border-bottom: 1px solid var(--doc-border); }
.sd-graph { position: relative; font-family: var(--doc-font); color: var(--doc-text); margin: 4px 0; }
${fitToColumn('.sd-graph')}
.sd-graph-edges { position: absolute; left: 0; top: 0; overflow: visible; pointer-events: none; }
.sd-graph-edit .sd-graph-edges { pointer-events: auto; }
.sd-graph-move .sd-graph-edges { pointer-events: none; }
.sd-graph-move .sd-edge-hit { pointer-events: stroke; cursor: pointer; }
.sd-graph-move .sd-edge-label, .sd-graph-edit .sd-edge-label { pointer-events: auto; cursor: pointer; }
.sd-graph-move { outline: none; margin-top: 30px; }
.sd-add { position: absolute; left: 0; top: -30px; z-index: 9; border: 1px solid var(--doc-border); background: var(--doc-bg); color: var(--doc-muted);
  font: 500 12px var(--doc-font); padding: 3px 9px; border-radius: 7px; cursor: pointer; opacity: .75; }
.sd-add:hover { opacity: 1; color: var(--doc-primary); border-color: var(--doc-primary); }
.sd-node { position: absolute; box-sizing: border-box; border-radius: var(--doc-node-radius);
  border: var(--doc-node-line-width) solid var(--doc-border); background: var(--doc-bg); padding: 9px 14px;
  font-size: ${FONT.title.size}px; line-height: 1.35; text-align: center; overflow: hidden; z-index: 2;
  display: flex; flex-direction: column; justify-content: center; }
:is(.sd-graph, .sd-legend) .sd-node[data-shape] { background: none; border: 0; border-radius: 0; box-shadow: none; }
.sd-shape { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: -1; }
.sd-shape path { fill: var(--n-fill, var(--doc-bg)); stroke: var(--n-line, var(--doc-border)); stroke-width: var(--doc-node-line-width); }
/* Legend: small samples with the classes of the drawing; a kind may still set its own proportion (circle) and margin (ring) */
.sd-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; margin: 2px 0 8px; font: 11.5px/1.4 var(--doc-font); color: var(--doc-muted); }
.sd-legend > span { display: inline-flex; align-items: center; gap: 6px; }
.sd-legend .sd-node { position: relative; flex: none; width: auto; height: 16px; min-width: 0; max-width: none; padding: 0; }
.sd-legend :where(.sd-node) { aspect-ratio: 7 / 5; margin: 0; }
.sd-legend .sd-shape path { vector-effect: non-scaling-stroke; }
.sd-legend-line { width: 48px; height: 16px; overflow: visible; flex: none; }
.sd-graph:not(.sd-graph-edit) .sd-node { position: absolute; }
.sd-node .sd-title { font-weight: ${FONT.title.weight}; letter-spacing: -.005em; }
.sd-node .sd-kind { font-size: ${FONT.kind.size}px; font-weight: ${FONT.kind.weight}; color: color-mix(in srgb, var(--n-accent, var(--doc-muted)) 70%, var(--doc-text)); letter-spacing: .03em; }
.sd-node .sd-desc { font-size: ${FONT.desc.size}px; color: color-mix(in srgb, currentColor 72%, transparent); margin-top: 2px; }
.sd-node-part { margin-top: 4px; text-align: left; }
.sd-node-part > :first-child { margin-top: 0; } .sd-node-part > :last-child { margin-bottom: 0; }
.sd-group { position: absolute; box-sizing: border-box; border: 1px solid color-mix(in srgb, var(--doc-primary) 14%, var(--doc-border));
  background: color-mix(in srgb, var(--doc-primary) 3.5%, var(--doc-bg)); border-radius: var(--doc-radius); }
/* Depth alternates between tinted and plain, so a group stands out from the one around it at every level */
.sd-group-alt { background: var(--doc-bg); }
/* Groups are filled: the lines run above them, only the titles lie above the lines */
.sd-group-label { position: absolute; z-index: 1; left: 12px; top: 7px; font-size: 11.5px; font-weight: 600; color: color-mix(in srgb, var(--doc-muted) 80%, var(--doc-text)); }
.sd-group-kind { margin-left: 6px; padding: 0 5px; border: 1px solid var(--doc-border); background: var(--doc-bg); border-radius: var(--doc-radius-s); font-size: ${FONT.kind.size}px; font-weight: ${FONT.kind.weight}; }
.sd-edge-line { fill: none; stroke: var(--doc-muted); stroke-width: var(--doc-line-width); }
.sd-edge-line.sd-dashed { stroke-dasharray: 5 4; }
.sd-edge-halo { fill: none; stroke: var(--doc-bg); stroke-width: calc(var(--doc-line-width) + 6px); }
.sd-edge-hit { fill: none; stroke: transparent; stroke-width: 12; }
.sd-mk-fill { fill: var(--doc-muted); }
.sd-mk-open { fill: var(--doc-bg); stroke: var(--doc-muted); stroke-width: 1.2; }
.sd-mk-head { fill: var(--doc-muted); }
.sd-mk-line { fill: none; stroke: var(--doc-muted); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.sd-edge-label-wrap { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; pointer-events: none; }
.sd-edge-label { background: var(--doc-bg); color: color-mix(in srgb, var(--doc-muted) 80%, var(--doc-text)); font: ${FONT.label.weight} ${LABEL_FONT}px/1.3 var(--doc-font);
  padding: 2px 4px; border-radius: 5px; text-align: center; white-space: pre; }
.sd-edge-end { fill: color-mix(in srgb, var(--doc-muted) 80%, var(--doc-text)); font: ${FONT.label.weight} ${LABEL_FONT}px var(--doc-font);
  paint-order: stroke; stroke: var(--doc-bg); stroke-width: 3px; stroke-linejoin: round; }
.sd-edge-label-parts { text-align: left; }
.sd-label-event { color: var(--doc-text); }
.sd-label-guard { font-family: var(--doc-font-mono); font-size: ${FONT.guard.size}px; font-weight: ${FONT.guard.weight}; color: var(--doc-muted); }
.sd-label-action { font-style: italic; }
.sd-edge-label-step { display: inline-flex; align-items: center; gap: 5px; color: var(--doc-text); }
${STEP_CSS}
.sd-graph-edit .sd-node { cursor: grab; user-select: none; }
.sd-graph-edit .sd-node.sd-dragging { cursor: grabbing; opacity: .95; box-shadow: 0 12px 28px -8px rgba(16,18,24,.3); z-index: 5; }
.sd-graph-edit .sd-node.sd-fixed::after { content: ''; position: absolute; right: 3px; top: 3px; width: 11px; height: 11px; background: var(--doc-primary); opacity: .7;
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z'/%3E%3C/svg%3E") center / contain no-repeat; }
.sd-graph-edit .sd-edge { cursor: pointer; }
.sd-graph-edit .sd-edge:hover .sd-edge-line { stroke: var(--doc-primary); }
.sd-selected.sd-node, .sd-selected.sd-group { outline: 2px solid var(--doc-primary); outline-offset: 3px; }
.sd-edge.sd-selected .sd-edge-line { stroke: var(--doc-primary); stroke-width: 2.5px; }
.sd-group-label { cursor: default; }
/* Linked element or group (drill-down): the name is the link, underlined like a link in the text */
.sd-link { color: inherit; text-decoration: underline; text-decoration-color: color-mix(in srgb, currentColor 45%, transparent); text-underline-offset: 3px; }
a.sd-link:hover { text-decoration-color: currentColor; }
a.sd-link:focus-visible { outline: 2px solid var(--doc-primary); outline-offset: 2px; border-radius: 2px; }
.sd-link.sd-broken { text-decoration: underline wavy var(--doc-danger); }
.sd-node-link { position: absolute; inset: 0; z-index: 1; text-decoration: none; }
/* Let clicks through the group area to the free area, the title stays clickable */
.sd-graph-edit .sd-group { pointer-events: none; }
.sd-graph-edit .sd-group-label { cursor: pointer; pointer-events: auto; }
.sd-connect { position: absolute; width: 14px; height: 14px; margin: -7px; display: none;
  border-radius: 50%; background: var(--doc-primary); border: 2px solid var(--doc-bg); cursor: crosshair; z-index: 6; }
.sd-connect-top { left: 50%; top: 0; } .sd-connect-right { left: 100%; top: 50%; }
.sd-connect-bottom { left: 50%; top: 100%; } .sd-connect-left { left: 0; top: 50%; }
.sd-node:is(:hover, .sd-selected):not(.sd-dragging) > .sd-connect { display: block; }
.sd-node:has(> .sd-connect):is(:hover, .sd-selected) { overflow: visible; }
.sd-node.sd-drop { outline: 2px dashed var(--doc-primary); outline-offset: 3px; }
.sd-edge-grip { position: absolute; box-sizing: border-box; width: 12px; height: 12px; margin: -6px; border-radius: 50%;
  background: var(--doc-bg); border: 2px solid var(--doc-primary); cursor: move; z-index: 6; }
.sd-guide { position: absolute; z-index: 8; pointer-events: none; background: var(--doc-primary); }
.sd-guide-x { top: 0; bottom: 0; width: 1px; }
.sd-guide-y { left: 0; right: 0; height: 1px; }
.sd-rubber { position: absolute; border: 1.5px solid var(--doc-primary); background: color-mix(in srgb, var(--doc-primary) 10%, transparent); border-radius: 3px; z-index: 8; pointer-events: none; }
.sd-connect-line { stroke: var(--doc-primary); stroke-width: 2; stroke-dasharray: 4 3; }
/* Looks. Mono: the theme colours become the text colour, so kinds stay apart by fill, line style and shape */
:is(.sd-graph, .sd-legend).sd-look-mono { --doc-primary: var(--doc-text); --doc-person: var(--doc-text); --doc-system: var(--doc-text);
  --doc-success: var(--doc-text); --doc-warning: var(--doc-text); --doc-danger: var(--doc-text); --doc-warning-bg: var(--doc-surface);
  --doc-series-1: var(--doc-text); --doc-series-2: var(--doc-text); --doc-series-3: var(--doc-text); --doc-series-4: var(--doc-text); }
/* Sketch: lines and outlines tremble (SVG filter). A border is drawn again by ::before and trembles there, so the text stays sharp. */
.sd-look-sketch :is(.sd-edge-line, .sd-shape path) { filter: url(#sd-sketch); }
.sd-look-sketch :is(.sd-node, .sd-group) { border-image: linear-gradient(transparent, transparent) 1; background-clip: padding-box; overflow: visible; }
.sd-look-sketch :is(.sd-node, .sd-group)::before { content: ''; position: absolute; inset: calc(-1 * var(--doc-node-line-width)); border: inherit; border-image: none; border-radius: inherit;
  filter: url(#sd-sketch); pointer-events: none; }
/* Mind map: main branches tinted in their colour, below them text on a line that continues the branch */
.sd-mind :where(.sd-edge[style]) .sd-edge-line { stroke: var(--sd-branch); stroke-width: ${MIND_LINE}px; }
.sd-mind .sd-node[data-depth="1"] { --n-line: var(--sd-branch); --n-fill: color-mix(in srgb, var(--sd-branch) 10%, var(--doc-bg)); border-color: var(--n-line); background: var(--n-fill); }
.sd-mind .sd-node[data-depth="2"] { background: none; border-width: 0 0 ${MIND_LINE}px; border-color: var(--sd-branch); border-radius: 0; box-shadow: none; padding: 2px 4px; justify-content: flex-end; }
.sd-mind .sd-node[data-depth="2"] .sd-title { font-weight: 500; }
`;
